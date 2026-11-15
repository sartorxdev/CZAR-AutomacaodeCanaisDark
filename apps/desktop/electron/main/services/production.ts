// @ts-nocheck
import { and, desc, eq, isNull, or } from 'drizzle-orm'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { unlink, rm } from 'node:fs/promises'
import { resolve, relative, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import ffprobeStatic from 'ffprobe-static'
import { apiUsage, assets, channels, ideas, molds, productions, productionLogs, productionSteps, publications, sceneAssets, thumbnails, type CzarDb } from '@czar/database'
import { PIPELINE_STEPS, ScriptSchema, ScenePlanSchema, VisualPlanSchema, TimelineSchema, SeoSchema, ThumbnailConceptSchema } from '@czar/shared'
import { aiFetch } from '@czar/ai-engine'
import { buildCustomApiRequest, extractCustomApiResponse } from './custom-ai-providers'
const execFileAsync = promisify(execFile)

export function parseJson(raw: string): unknown {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('A IA retornou conteúdo vazio em vez de JSON.');
  }
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  const withoutFence = cleaned
    .replace(/^\x60\x60\x60(?:json)?\s*/i, '')
    .replace(/\s*\x60\x60\x60\s*$/, '')
    .trim();
  try {
    return JSON.parse(withoutFence);
  } catch {
    const start = withoutFence.indexOf('{');
    if (start >= 0) {
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let index = start; index < withoutFence.length; index += 1) {
        const char = withoutFence[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (char === '\\') escaped = true;
          else if (char === '"') inString = false;
          continue;
        }
        if (char === '"') inString = true;
        else if (char === '{') depth += 1;
        else if (char === '}') {
          depth -= 1;
          if (depth === 0) {
            try { return JSON.parse(withoutFence.slice(start, index + 1)); }
            catch { break; }
          }
        }
      }
    }
    const looksTruncated = /(?:\{|\[|,|:)\s*$/.test(withoutFence) ||
      (withoutFence.match(/\{/g)?.length ?? 0) > (withoutFence.match(/\}/g)?.length ?? 0);
    throw new Error(looksTruncated
      ? 'A resposta JSON da IA parece truncada. O CZAR não recebeu o objeto completo; tente novamente com lotes menores.'
      : 'A IA não retornou um objeto JSON válido. Verifique o formato da resposta e tente novamente.');
  }
}

const VISUAL_PROVIDER_PRIORITY = ["local", "openrouter", "anthropic", "deepseek", "openai"];
const VISUAL_PROVIDER_KEY = { local: "localAgents", openrouter: "openrouter", anthropic: "anthropic", deepseek: "deepseek", openai: "openai" };
const isProviderConfigured = (keys, id) => id === "local" ? Array.isArray(keys?.localAgents) && keys.localAgents.some((agent) => agent.enabled) : Boolean(keys?.[VISUAL_PROVIDER_KEY[id]]);

export function getVisualProviderFallbackOrder(autoMode, activeProvider, keys, unavailable = []) {
  if (typeof activeProvider === "string" && activeProvider.startsWith("custom_")) {
    const active = (keys?.customProviders || []).find((item) => "custom_" + item.id === activeProvider && (item.apiKey || item.apiFormat === 'custom') && item.models?.some((model) => model.selected));
    return active && !unavailable.includes(activeProvider) ? [activeProvider] : [];
  }
  if (activeProvider === "local") return isProviderConfigured(keys, "local") && !unavailable.includes("local") ? ["local"] : [];
  const configured = VISUAL_PROVIDER_PRIORITY.filter((id) => isProviderConfigured(keys, id));
  if (!autoMode) {
    const manualPriority = ["local", "deepseek", "openai", "anthropic", "openrouter"].filter((id) => isProviderConfigured(keys, id));
    return [...new Set([activeProvider, ...manualPriority])].filter((id) => isProviderConfigured(keys, id));
  }
  if (activeProvider === "openrouter") return keys?.openrouter && !unavailable.includes("openrouter") ? ["openrouter"] : [];
  return [...new Set([activeProvider, ...configured])].filter((id) =>
    isProviderConfigured(keys, id) && !unavailable.includes(id)
  );
}

async function describeProviderHttpError(response, provider, stage) {
  let detail = '';
  try {
    const payload = await response.clone().json();
    detail = payload?.error?.message ?? payload?.message ?? payload?.error?.type ?? '';
  } catch {
    try { detail = (await response.clone().text()).slice(0, 260); } catch {}
  }
  const safeDetail = typeof detail === 'string' ? detail.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 260) : '';
  const context = (stage ? ' durante ' + stage : '') + '.';
  if (response.status === 401) return 'A API ' + provider + ' recusou a autenticação (HTTP 401). Confira se a chave está correta, ativa e enviada como Bearer token.' + (safeDetail ? ' Detalhe: ' + safeDetail : '');
  if (response.status === 403) return 'A API ' + provider + ' negou o acesso (HTTP 403). A chave pode não ter permissão para este modelo, ou o saldo/limite da conta pode ser insuficiente.' + (safeDetail ? ' Detalhe: ' + safeDetail : '');
  if (response.status === 429) return 'Limite/cota da ' + provider + ' atingido (HTTP 429).' + (safeDetail ? ' Detalhe: ' + safeDetail : '');
  return 'Falha na ' + provider + ' (HTTP ' + response.status + (safeDetail ? ': ' + safeDetail : '') + ')' + context;
}

function normalizeScriptPayload(value) {
  const root=value&&typeof value==='object'?value:{}
  const nested=root.script??root.roteiro??root.result
  const source=nested&&typeof nested==='object'?nested:root
  const firstString=(...values)=>values.find(item=>typeof item==='string'&&item.trim().length>0)
  const rawSections=source.sections??source.secoes??source.chapters??source.parts
  const sections=Array.isArray(rawSections)?rawSections.map((item,index)=>{
    if(typeof item==='string')return {heading:'Parte '+(index+1),text:item.trim()}
    const row=item&&typeof item==='object'?item:{}
    return {heading:firstString(row.heading,row.title,row.titulo,row.name)||'Parte '+(index+1),text:firstString(row.text,row.content,row.body,row.conteudo,row.narration)||''}
  }).filter(item=>item.text.trim().length>0):[]
  const hook=firstString(source.hook,source.intro,source.opening,source.gancho,source.introducao)||''
  const outro=firstString(source.outro,source.conclusion,source.ending,source.encerramento,source.conclusao)||''
  const title=firstString(source.title,source.titulo,source.videoTitle,source.topic)||''
  const words=[hook,...sections.map(item=>item.text),outro].join(' ').trim().split(/\s+/).filter(Boolean).length
  return {title,hook,sections,outro,estimatedWords:words}
}
function validateScript(value,provider,targetMinutes=8) {
  const parsed=ScriptSchema.safeParse(normalizeScriptPayload(value))
  if(!parsed.success)throw new Error('O roteiro de '+provider+' não passou na validação: '+parsed.error.issues.slice(0,5).map(i=>i.path.join('.')+' '+i.message).join('; '))
  const words=[parsed.data.hook,...parsed.data.sections.map(section=>section.text),parsed.data.outro].join(' ').trim().split(/\s+/).filter(Boolean).length
  const minimum=Math.max(20,Math.floor(targetMinutes*125*0.65))
  if(words<minimum)throw new Error('Roteiro incompleto: '+words+' palavras recebidas; mínimo esperado '+minimum+' para '+targetMinutes+' minutos. O CZAR não vai avançar com um roteiro vazio ou resumido.')
  return {...parsed.data,estimatedWords:words}
}
function buildScenePlanFromScript(script) {
	const fullText = [
		script.hook,
		...script.sections.map((section) => section.text),
		script.outro
	].map((part) => part.trim()).filter(Boolean).join("\n\n");
	const sentences = fullText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [fullText];
	const scenes = [];
	let chunk = [];
	const flush = () => {
		if (!chunk.length) return;
		const narration = chunk.join(" ").trim();
		const words = narration.split(/\s+/).filter(Boolean).length;
		scenes.push({
			index: scenes.length,
			narration,
			approxDurationSec: Math.max(2, Math.min(12, words / 2.5)),
			onScreenText: "",
			mood: "narrative"
		});
		chunk = [];
	};
	for (const sentence of sentences) {
		const words = sentence.trim().split(/\s+/).filter(Boolean);
		for (let offset = 0; offset < words.length; offset += 20) {
			const part = words.slice(offset, offset + 20).join(" ");
			const currentCount = chunk.join(" ").split(/\s+/).filter(Boolean).length;
			if (chunk.length && currentCount + Math.min(20, words.length - offset) > 20) flush();
			chunk.push(part);
			if (offset + 20 < words.length) flush();
		}
	}
	flush();
	if (!scenes.length) throw new Error("O roteiro está vazio. Gere um roteiro antes de dividir as cenas.");
	return { scenes: scenes.map((scene, index) => ({
		...scene,
		index
	})) };
}
function normalizeSceneIndexes(plan) {
	return {
		...plan,
		scenes: plan.scenes.map((scene, index) => ({
			...scene,
			index
		}))
	};
}
function normalizeScenePlanPayload(value) {
	if (!value || typeof value !== "object" || !Array.isArray(value.scenes)) return value;
	const scenes = value.scenes;
	return {
		...value,
		scenes: scenes.map((scene, index) => {
			const narration = typeof scene.narration === "string" ? scene.narration : "";
			const raw = Number(scene.approxDurationSec);
			const estimated = Math.max(.8, Math.min(90, narration.trim().split(/\s+/).filter(Boolean).length / 2.5));
			const duration = Number.isFinite(raw) ? Math.max(.8, Math.min(90, raw)) : estimated;
			return {
				...scene,
				index,
				approxDurationSec: duration
			};
		})
	};
}
function normalizeVisualPlanPayload(value, scenePlan) {
	const envelope = value && typeof value === "object" ? value : {};
	const payload = envelope.visualPlan && typeof envelope.visualPlan === "object" ? envelope.visualPlan : envelope;
	if (!Array.isArray(payload.scenes)) {
		throw new Error("A IA retornou JSON válido, mas não incluiu a lista obrigatória de cenas do plano visual.");
	}
	if (payload.scenes.length !== scenePlan.scenes.length) {
		throw new Error("Plano visual incompleto: a IA retornou " + payload.scenes.length + " direções para " + scenePlan.scenes.length + " cenas. O CZAR não vai inventar visuais ausentes.");
	}
	return {
		...payload,
		scenes: payload.scenes.map((raw, index) => {
			if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
				throw new Error("Direção visual inválida na cena " + (index + 1) + ".");
			}
			return { ...raw, index };
		})
	};
}
async function generateScript(provider, keys, context, signal) {
	const system = [
		"Você é roteirista e produtor editorial especializado em vídeos originais para YouTube.",
		"Crie um roteiro autoral, factual e envolvente. Não invente estatísticas, estudos, citações ou acontecimentos.",
		"Se o tema exigir fatos atuais que não foram fornecidos, sinalize a necessidade de checagem em vez de inventar.",
		"Não copie roteiros de terceiros. Não alegue ter pesquisado fontes externas.",
		"Responda somente JSON válido compatível com: {title:string,hook:string,sections:[{heading:string,text:string}],outro:string,estimatedWords:number}.",
		"O roteiro deve respeitar a duração solicitada. Para vídeos longos, use 125 a 140 palavras por minuto. Para Shorts de até 90 segundos, seja conciso e produza aproximadamente 2,0 a 2,3 palavras por segundo, sem introdução longa ou CTA artificial. Nunca force um roteiro de vídeo longo em um Short."
	].join(" ");
	const user = JSON.stringify({
		tarefa: "Criar roteiro completo de vídeo original.",
		tema: context.topic,
		canal: context.channel,
		duracaoMinutos: context.targetMinutes,
		palavrasEsperadas: context.targetMinutes <= 1.5 ? {
			minimo: Math.max(20, Math.round(context.targetMinutes * 120)),
			alvo: Math.max(24, Math.round(context.targetMinutes * 132)),
			maximo: Math.max(30, Math.round(context.targetMinutes * 145))
		} : {
			minimo: Math.round(context.targetMinutes * 125),
			alvo: Math.round(context.targetMinutes * 132),
			maximo: Math.round(context.targetMinutes * 140)
		},
		idioma: context.language,
		molde: {
			nome: context.mold.name,
			descricao: context.mold.description,
			perfilEdicao: context.mold.profile
		},
		instrucoesAdicionais: context.extraInstructions ?? "",
		orientacoes: {
			hook: "Comece com um gancho claro, sem clickbait enganoso.",
			estrutura: "Organize seções com progressão lógica.",
			outro: "Finalize naturalmente; CTA apenas se combinar com o canal.",
			estimativa: "Aproxime a quantidade de palavras da duração, considerando ritmo de narração normal."
		}
	});
	if (provider.startsWith("custom_")) {
		const config = (keys.customProviders || []).find((item) => item.id === provider.slice(7));
		const selectedModel = config?.models?.find((item) => item.id === context.providerModel && item.selected)?.id || config?.defaultModel;
		const generated = await generateStructured(provider, { ...keys, customModel: selectedModel }, system, user, signal, 12000, "geração do roteiro");
		return { script: validateScript(generated.value, (config?.name || "API personalizada") + " · " + generated.model, context.targetMinutes), model: generated.model, inputTokens: generated.inputTokens, outputTokens: generated.outputTokens };
	}
	if (provider === "local") {
		const generated = await generateStructured("local", keys, system, user, signal, 12000, "geração do roteiro");
		const activeName = (keys.localAgents || []).find((agent) => agent.enabled)?.name || "IA local";
		return { script: validateScript(generated.value, activeName, context.targetMinutes), model: generated.model, inputTokens: generated.inputTokens, outputTokens: generated.outputTokens };
	}
	if (provider === "deepseek") {
		const key = keys.deepseek;
		if (!key) throw new Error("Configure a chave DeepSeek na Central de IA.");
		const response = await aiFetch("https://api.deepseek.com/chat/completions", {
			method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
			body: JSON.stringify({ model: "deepseek-flash", thinking: { type: "disabled" }, temperature: .7, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }), signal
		});
		if (!response.ok) throw new Error(await describeProviderHttpError(response, "DeepSeek", "geração do roteiro"));
		const body = await response.json(); const raw = body.choices?.[0]?.message?.content;
		if (!raw) throw new Error("DeepSeek retornou uma resposta vazia.");
		return { script: validateScript(parseJson(raw), "DeepSeek V4.1 Flash", context.targetMinutes), model: body.model ?? "deepseek-flash", inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 };
	}
	if (provider === "openrouter") {
		const key = keys.openrouter;
		if (!key) throw new Error("Configure a chave OpenRouter na Central de IA.");
		const model = context.providerModel || "openrouter/free";
		const response = await aiFetch("https://openrouter.ai/api/v1/chat/completions", {
			method: "POST",
			headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "HTTP-Referer": "https://czar.app", "X-Title": "CZAR" },
			body: JSON.stringify({ model, temperature: .7, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
			signal
		});
		if (!response.ok) throw new Error(await describeProviderHttpError(response, "OpenRouter", "geração do roteiro"));
		const body = await response.json(); const raw = body.choices?.[0]?.message?.content;
		if (!raw) throw new Error("OpenRouter retornou uma resposta vazia.");
		return { script: validateScript(parseJson(raw), "OpenRouter · " + model, context.targetMinutes), model: body.model ?? model, inputTokens: body.usage?.prompt_tokens ?? 0, outputTokens: body.usage?.completion_tokens ?? 0 };
	}
	if (provider === "openai") {
		const key = keys.openai;
		if (!key) throw new Error("Configure e teste a API OpenAI ou selecione Claude na Central de IA.");
		const response = await aiFetch("https://api.openai.com/v1/chat/completions", {
			method: "POST",
			headers: {
				Authorization: "Bearer " + key,
				"Content-Type": "application/json"
			},
			body: JSON.stringify({
				model: "gpt-4.1",
				temperature: .7,
				...(provider === "openrouter" ? {} : { response_format: { type: "json_object" } }),
				messages: [{
					role: "system",
					content: system
				}, {
					role: "user",
					content: user
				}]
			}),
			signal
		});
		if (!response.ok) throw new Error(await describeProviderHttpError(response, "OpenAI", "geração do roteiro"));
		const body = await response.json();
		const raw = body.choices?.[0]?.message?.content;
		if (!raw) throw new Error("OpenAI retornou uma resposta vazia.");
		return {
			script: validateScript(parseJson(raw), "OpenAI", context.targetMinutes),
			model: body.model ?? "gpt-4.1",
			inputTokens: body.usage?.prompt_tokens ?? 0,
			outputTokens: body.usage?.completion_tokens ?? 0
		};
	}
	const key = keys.anthropic;
	if (!key) throw new Error("Configure e teste a API Anthropic ou selecione OpenAI na Central de IA.");
	const response = await aiFetch("https://api.anthropic.com/v1/messages", {
		method: "POST",
		headers: {
			"x-api-key": key,
			"anthropic-version": "2023-06-01",
			"content-type": "application/json"
		},
		body: JSON.stringify({
			model: "claude-sonnet-4-5",
			max_tokens: 7e3,
			temperature: .7,
			system,
			messages: [{
				role: "user",
				content: user
			}]
		}),
		signal
	});
	if (!response.ok) throw new Error(await describeProviderHttpError(response, "Anthropic", "geração do roteiro"));
	const body = await response.json();
	const raw = body.content?.find((x) => x.type === "text")?.text;
	if (!raw) throw new Error("Claude retornou uma resposta vazia.");
	return {
		script: validateScript(parseJson(raw), "Claude", context.targetMinutes),
		model: body.model ?? "claude-sonnet-4-5",
		inputTokens: body.usage?.input_tokens ?? 0,
		outputTokens: body.usage?.output_tokens ?? 0
	};
}
let openRouterFreeModelCache = { expiresAt: 0, models: [] };
let openRouterFreeModelCursor = 0;

export function filterOpenRouterFreeModels(models, preferredModel = "openrouter/free") {
  const ids = Array.isArray(models) ? models
    .map((item) => typeof item === "string" ? item : item?.id)
    .filter((id) => typeof id === "string" && id.endsWith(":free")) : [];
  const unique = [...new Set(ids)];
  if (preferredModel && preferredModel.endsWith(":free")) {
    return [preferredModel, ...unique.filter((id) => id !== preferredModel)];
  }
  return unique;
}

async function getOpenRouterFreeModels(key, signal, preferredModel) {
  if (openRouterFreeModelCache.expiresAt > Date.now() && openRouterFreeModelCache.models.length) {
    return filterOpenRouterFreeModels(openRouterFreeModelCache.models, preferredModel);
  }
  const response = await aiFetch("https://openrouter.ai/api/v1/models?output_modalities=text", {
    method: "GET",
    headers: { Authorization: "Bearer " + key, "HTTP-Referer": "https://czar.app", "X-Title": "CZAR" },
    signal
  });
  if (!response.ok) throw new Error(await describeProviderHttpError(response, "OpenRouter", "consulta dos modelos gratuitos"));
  const payload = await response.json();
  const models = filterOpenRouterFreeModels(payload.data, preferredModel);
  if (!models.length) throw new Error("O OpenRouter não retornou modelos de texto gratuitos disponíveis. Nenhum modelo pago será usado.");
  openRouterFreeModelCache = { expiresAt: Date.now() + 5 * 60 * 1000, models };
  return models;
}

async function generateStructured(provider, keys, system, user, signal, maxOutputTokens = 1400, operation = "planejamento de cenas") {
	const localAgents = (keys.localAgents || []).filter((agent) => agent.enabled);
	const customConfig = provider.startsWith("custom_") ? (keys.customProviders || []).find((item) => item.id === provider.slice(7) && item.models?.some((model) => model.id === (keys.customModel || item.defaultModel) && model.selected)) : null;
	const model = provider.startsWith("custom_") ? (keys.customModel || customConfig?.defaultModel) : provider === "local" ? (localAgents[0]?.modelId || "local") : provider === "deepseek" ? "deepseek-flash" : provider === "openai" ? "gpt-4.1" : provider === "openrouter" ? (keys.openrouterModel || "openrouter/free") : "claude-sonnet-4-5";
	const key = provider.startsWith("custom_") ? customConfig?.apiKey : provider === "deepseek" ? keys.deepseek : provider === "openai" ? keys.openai : provider === "openrouter" ? keys.openrouter : provider === "local" ? "local" : keys.anthropic;
	if (provider === "local" && !localAgents.length) throw new Error("Adicione e ative pelo menos uma IA local na Central de IA.");
	if (provider.startsWith("custom_") && !customConfig) throw new Error("API personalizada não encontrada ou modelo não habilitado. Confira os modelos selecionados na Central de IA.");
	if (!key && !(provider.startsWith("custom_") && customConfig?.apiFormat === "custom")) throw new Error(provider === "deepseek" ? "Configure a chave DeepSeek na Central de IA." : provider === "openai" ? "Configure a chave OpenAI na Central de IA." : provider === "openrouter" ? "Configure a chave OpenRouter na Central de IA." : "Configure a chave Anthropic na Central de IA.");
	let raw = null, actualModel = model, inputTokens = 0, outputTokens = 0;
	if (provider.startsWith("custom_")) {
		let endpoint="",headers={"Content-Type":"application/json"},requestBody:any={};
		if(customConfig.apiFormat==="custom"){
			const request=buildCustomApiRequest(customConfig,key,{model,system,user,maxOutputTokens});
			const response=await aiFetch(request.url,{method:request.method,headers:request.headers,body:JSON.stringify(request.body),signal});
			if(!response.ok)throw new Error(await describeProviderHttpError(response,customConfig.name,operation));
			const body=await response.json();const extracted=extractCustomApiResponse(body,customConfig);
			raw=typeof extracted==='string'?extracted:JSON.stringify(extracted);
			actualModel=body.model??model;inputTokens=body.usage?.prompt_tokens??body.usage?.input_tokens??0;outputTokens=body.usage?.completion_tokens??body.usage?.output_tokens??0;
		}else{
		if(customConfig.apiFormat==="anthropic"){
			endpoint=customConfig.baseUrl.replace(/\/+$/,"")+"/messages";headers={...headers,"x-api-key":key,"anthropic-version":"2023-06-01"};requestBody={model,max_tokens:maxOutputTokens,temperature:.35,system,messages:[{role:"user",content:user}]};
		}else if(customConfig.apiFormat==="gemini"){
			endpoint=customConfig.baseUrl.replace(/\/+$/,"")+"/"+model+":generateContent?key="+encodeURIComponent(key);requestBody={systemInstruction:{parts:[{text:system}]},contents:[{role:"user",parts:[{text:user}]}],generationConfig:{temperature:.35,maxOutputTokens,responseMimeType:"application/json"}};
		}else{
			endpoint=customConfig.baseUrl.replace(/\/+$/,"")+"/chat/completions";headers={...headers,Authorization:"Bearer "+key};requestBody={model,temperature:.35,max_tokens:maxOutputTokens,response_format:{type:"json_object"},messages:[{role:"system",content:system},{role:"user",content:user}]};
		}
		const response = await aiFetch(endpoint, { method:"POST", headers, body:JSON.stringify(requestBody), signal });
		if (!response.ok) throw new Error(await describeProviderHttpError(response,customConfig.name,operation));
		const body=await response.json();
		if(customConfig.apiFormat==="anthropic")raw=body.content?.filter((x)=>x.type==="text").map((x)=>x.text).join("\n")??null;
		else if(customConfig.apiFormat==="gemini")raw=body.candidates?.[0]?.content?.parts?.map((x)=>x.text||"").join("\n")??null;
		else raw=body.choices?.[0]?.message?.content??null;
		if(!raw)throw new Error(customConfig.name+" retornou uma resposta vazia.");
		actualModel=body.model??model;inputTokens=body.usage?.prompt_tokens??body.usage?.input_tokens??body.usageMetadata?.promptTokenCount??0;outputTokens=body.usage?.completion_tokens??body.usage?.output_tokens??body.usageMetadata?.candidatesTokenCount??0;
		}
	} else if (provider === "local") {
		let lastError = null;
		for (const agent of localAgents) {
			try {
				let candidateRaw = "";
				let acceptedBody = null;
				let parseFailure = null;
				for (let attempt = 1; attempt <= 2; attempt += 1) {
					const repairSystem = attempt === 1 ? system : system + " REGRA CRÍTICA: sua resposta anterior não era JSON válido. Gere novamente do zero e retorne exclusivamente um único objeto JSON válido, sem Markdown, comentários ou texto antes/depois. Preserve todos os campos e conteúdo exigidos.";
					const repairUser = attempt === 1 ? user : "A resposta anterior inválida foi: " + JSON.stringify(candidateRaw.slice(0, 14000)) + "\n\nReescreva a resposta corrigida como JSON válido para esta tarefa: " + user;
					const response = await aiFetch(agent.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
						method: "POST", headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ model: agent.modelId, max_tokens: maxOutputTokens, temperature: attempt === 1 ? .25 : .1, response_format: { type: "json_object" }, messages: [{ role: "system", content: repairSystem }, { role: "user", content: repairUser }] }), signal
					});
					if (!response.ok) throw new Error("HTTP " + response.status + " no agente local " + agent.name + ".");
					const body = await response.json();
					const choice = body.choices?.[0];
					candidateRaw = choice?.message?.content ?? "";
					if (choice?.finish_reason === "length") throw new Error("O modelo local " + agent.name + " atingiu o limite de saída; reduza o tamanho da tarefa ou use um modelo com maior janela de saída.");
					if (typeof candidateRaw !== "string" || !candidateRaw.trim()) throw new Error("O modelo local " + agent.name + " retornou resposta vazia.");
					try { parseJson(candidateRaw); acceptedBody = body; parseFailure = null; break; }
					catch (error) { parseFailure = error; if (attempt === 1) console.warn("[CZAR] JSON inválido do agente local " + agent.name + " em " + operation + "; solicitando correção estruturada."); }
				}
				if (parseFailure) throw new Error("O agente local " + agent.name + " não conseguiu corrigir o JSON após uma segunda geração. " + (parseFailure instanceof Error ? parseFailure.message : String(parseFailure)));
				raw = candidateRaw;
				actualModel = agent.name + " · " + agent.modelId;
				inputTokens = acceptedBody?.usage?.prompt_tokens ?? 0;
				outputTokens = acceptedBody?.usage?.completion_tokens ?? 0;
				break;
			} catch (error) {
				if (signal?.aborted) throw error;
				lastError = error;
				console.warn("[CZAR] Agente local " + agent.name + " falhou em " + operation + "; tentando o próximo agente ativo.", error instanceof Error ? error.message : String(error));
			}
		}
		if (!raw) throw new Error("Nenhuma das IAs locais ativas conseguiu concluir " + operation + ". " + (lastError instanceof Error ? lastError.message : "Sem resposta válida."));
	} else if (provider === "deepseek" || provider === "openai" || provider === "openrouter") {
		const endpoint = provider === "deepseek" ? "https://api.deepseek.com/chat/completions" : provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
		const headers = {
			Authorization: "Bearer " + key,
			"Content-Type": "application/json",
			...(provider === "openrouter" ? { "HTTP-Referer": "https://czar.app", "X-Title": "CZAR" } : {})
		};
		const messages = [{ role: "system", content: system }, { role: "user", content: user }];
		if (provider === "openrouter") {
			const availableModels = await getOpenRouterFreeModels(key, signal, keys.openrouterModel || "openrouter/free");
			const startIndex = openRouterFreeModelCursor % availableModels.length;
			const rotatedModels = [...availableModels.slice(startIndex), ...availableModels.slice(0, startIndex)];
			const fallbackModels = rotatedModels.slice(0, Math.min(8, rotatedModels.length));
			let lastError = null;
			let completed = false;
			for (let index = 0; index < fallbackModels.length; index++) {
				const currentModel = fallbackModels[index];
				try {
					const response = await aiFetch(endpoint, {
						method: "POST", headers,
						body: JSON.stringify({ models: fallbackModels.slice(index), max_tokens: maxOutputTokens, temperature: .35, messages }),
						signal
					});
					if (!response.ok) throw new Error(await describeProviderHttpError(response, "OpenRouter", operation));
					const body = await response.json();
					const choice = body.choices?.[0];
					const servedModel = body.model || currentModel;
					if (choice?.finish_reason === "length") throw new Error("O modelo " + servedModel + " atingiu o limite de tokens em " + operation + ". Tentando outro modelo gratuito do OpenRouter.");
					const candidateRaw = choice?.message?.content ?? null;
					if (!candidateRaw) throw new Error("O modelo " + servedModel + " retornou uma resposta vazia. Tentando outro modelo gratuito do OpenRouter.");
					let parsed;
					try { parsed = parseJson(candidateRaw); }
					catch (parseError) { throw new Error("O modelo " + servedModel + " retornou JSON inválido ou truncado: " + (parseError instanceof Error ? parseError.message : String(parseError)) + ". Tentando outro modelo gratuito do OpenRouter."); }
					actualModel = servedModel;
					raw = candidateRaw;
					inputTokens = body.usage?.prompt_tokens ?? 0;
					outputTokens = body.usage?.completion_tokens ?? 0;
					const servedIndex = availableModels.indexOf(servedModel);
					openRouterFreeModelCursor = servedIndex >= 0 ? servedIndex + 1 : (startIndex + index + 1) % availableModels.length;
					if (index > 0) console.info("[CZAR] OpenRouter alternou para modelo gratuito " + servedModel + " após falha do modelo anterior.");
					completed = true;
					break;
				} catch (attemptError) {
					if (signal?.aborted) throw attemptError;
					lastError = attemptError;
					if (index < fallbackModels.length - 1) console.warn("[CZAR] OpenRouter: modelo gratuito " + currentModel + " falhou em " + operation + "; tentando o próximo. " + (attemptError instanceof Error ? attemptError.message : String(attemptError)));
				}
			}
			if (!completed) throw new Error("Todos os modelos gratuitos disponíveis do OpenRouter falharam em " + operation + ". " + (lastError instanceof Error ? lastError.message : String(lastError || "Sem resposta válida.")));
		} else {
			const response = await aiFetch(endpoint, {
				method: "POST", headers,
				body: JSON.stringify({
					model,
					max_tokens: maxOutputTokens,
					...(provider === "deepseek" ? { thinking: { type: "disabled" } } : {}),
					temperature: .35,
					response_format: { type: "json_object" },
					messages
				}),
				signal
			});
			if (!response.ok) throw new Error(await describeProviderHttpError(response, provider === "deepseek" ? "DeepSeek" : "OpenAI", operation));
			const body = await response.json();
			const choice = body.choices?.[0];
			if (choice?.finish_reason === "length") throw new Error("A IA esgotou o limite de tokens durante " + operation + ". A resposta foi descartada para não aceitar JSON truncado.");
			raw = choice?.message?.content ?? null;
			actualModel = body.model ?? model;
			inputTokens = body.usage?.prompt_tokens ?? 0;
			outputTokens = body.usage?.completion_tokens ?? 0;
		}

	} else {
		const response = await aiFetch("https://api.anthropic.com/v1/messages", {
			method: "POST",
			headers: {
				"x-api-key": key,
				"anthropic-version": "2023-06-01",
				"content-type": "application/json"
			},
			body: JSON.stringify({
				model,
				max_tokens: 12e3,
				temperature: .35,
				system,
				messages: [{
					role: "user",
					content: user
				}]
			}),
			signal
		});
		if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "A chave Anthropic foi recusada." : response.status === 429 ? "Limite da Anthropic atingido." : `Falha na Anthropic ao planejar cenas (HTTP ${response.status}).`);
		const body = await response.json();
		raw = body.content?.find((x) => x.type === "text")?.text ?? null;
		actualModel = body.model ?? model;
		inputTokens = body.usage?.input_tokens ?? 0;
		outputTokens = body.usage?.output_tokens ?? 0;
	}
	if (!raw) throw new Error("A IA retornou um planejamento vazio.");
	return {
		value: parseJson(raw),
		model: actualModel,
		inputTokens,
		outputTokens
	};
}
async function probeDuration(filePath) {
	if (!ffprobeStatic.path) throw new Error("FFprobe não está disponível nesta instalação do CZAR.");
	const { stdout } = await execFileAsync(ffprobeStatic.path, [
		"-v",
		"error",
		"-show_entries",
		"format=duration",
		"-of",
		"json",
		filePath
	], {
		timeout: 2e4,
		maxBuffer: 1048576
	});
	const data = JSON.parse(stdout.toString());
	const duration = Number(data.format?.duration);
	if (!Number.isFinite(duration) || duration <= 0) throw new Error(`Não foi possível identificar a duração do arquivo: ${filePath.split(/[\\\\/]/).pop()}`);
	return duration;
}
function buildCaptionWords(text, startSec, durationSec, enabled) {
	if (!enabled) return [];
	const words = text.trim().split(/\\s+/).filter(Boolean);
	if (!words.length) return [];
	const total = words.reduce((sum, word) => sum + Math.max(1, word.length), 0);
	let cursor = startSec;
	return words.map((word, index) => {
		const slice = durationSec * (Math.max(1, word.length) / total);
		const start = cursor;
		const end = index === words.length - 1 ? startSec + durationSec : Math.min(startSec + durationSec, cursor + slice);
		cursor = end;
		return {
			text: word,
			startSec: Number(start.toFixed(3)),
			endSec: Number(end.toFixed(3))
		};
	});
}
function createProductionService(db, getCredentials, generateNarration, searchMedia, downloadMedia, listVoices = async () => []) {
	const workers = /* @__PURE__ */ new Map();
	const aborters = /* @__PURE__ */ new Map();
	const cancelled = /* @__PURE__ */ new Set();
	const paused = /* @__PURE__ */ new Set();
	function log(productionId, level, message, step = null) {
		db.insert(productionLogs).values({
			productionId,
			level,
			message,
			step
		}).run();
	}
	function snapshot(id) {
		const [production] = db.select().from(productions).where((0, eq)(productions.id, id)).limit(1).all();
		if (!production) throw new Error("Produção não encontrada.");
		const channel = db.select().from(channels).where((0, eq)(channels.id, production.channelId)).get();
		const mold = db.select().from(molds).where((0, eq)(molds.id, production.moldId)).get();
		const steps = db.select().from(productionSteps).where((0, eq)(productionSteps.productionId, id)).all();
		const logs = db.select().from(productionLogs).where((0, eq)(productionLogs.productionId, id)).orderBy((0, desc)(productionLogs.id)).limit(100).all();
		const sceneOutput = steps.find((s) => s.step === "scenes")?.output;
		const visualOutput = steps.find((s) => s.step === "visual_plan")?.output;
		const audioAssets = db.select({
			sceneIndex: sceneAssets.sceneIndex,
			assetId: assets.id,
			sizeBytes: assets.sizeBytes,
			createdAt: assets.createdAt
		}).from(sceneAssets).innerJoin(assets, (0, eq)(sceneAssets.assetId, assets.id)).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.role, "narration"))).all();
		const visualAssets = db.select({
			sceneAssetId: sceneAssets.id,
			sceneIndex: sceneAssets.sceneIndex,
			assetId: assets.id,
			kind: assets.kind,
			path: assets.path,
			thumbPath: assets.thumbPath,
			provider: assets.provider,
			sourceUrl: assets.sourceUrl,
			author: assets.author,
			license: assets.license,
			licenseUrl: assets.licenseUrl,
			attribution: assets.attribution,
			attributionRequired: assets.attributionRequired,
			width: assets.width,
			height: assets.height,
			durationSec: assets.durationSec,
			query: sceneAssets.query
		}).from(sceneAssets).innerJoin(assets, (0, eq)(sceneAssets.assetId, assets.id)).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.role, "visual"))).all().sort((a, b) => a.sceneAssetId - b.sceneAssetId);
		const thumbnailRows = db.select().from(thumbnails).where((0, eq)(thumbnails.productionId, id)).orderBy((0, desc)(thumbnails.version)).all();
		return {
			...production,
			channelName: channel?.name ?? "Canal removido",
			moldName: mold?.name ?? "Molde removido",
			steps,
			logs,
			scenePlan: sceneOutput?.scenePlan ?? null,
			visualPlan: visualOutput?.visualPlan ?? null,
			audioAssets,
			visualAssets,
			thumbnails: thumbnailRows,
			qaReport: production.qaReport ?? null
		};
	}
	function recoverInterrupted() {
		const interrupted = db.select().from(productions).all().filter((item) => [
			"SCRIPTING",
			"GENERATING_AUDIO",
			"GENERATING_ASSETS"
		].includes(item.state));
		for (const item of interrupted) {
			db.update(productionSteps).set({
				status: "pending",
				error: "Execução interrompida ao fechar o CZAR.",
				finishedAt: /* @__PURE__ */ new Date()
			}).where((0, and)((0, eq)(productionSteps.productionId, item.id), (0, eq)(productionSteps.status, "running"))).run();
			db.update(productions).set({
				state: "PENDING",
				paused: true,
				error: null,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, item.id)).run();
			log(item.id, "warn", "Execução interrompida pela saída do aplicativo. Retome para continuar.", item.currentStep ?? "script");
		}
	}
	async function runScript(id) {
		if (workers.has(id)) return;
		const worker = (async () => {
			try {
				const production = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!production || production.state === "CANCELLED") return;
				if (production.paused || paused.has(id)) return;
				const step = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "script"))).get();
				if (step?.status === "done") {
					db.update(productions).set({
						state: "READY_FOR_REVIEW",
						currentStep: "script",
						progress: 35,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					return;
				}
				db.update(productionSteps).set({
					status: "running",
					attempts: (step?.attempts ?? 0) + 1,
					startedAt: /* @__PURE__ */ new Date(),
					finishedAt: null,
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "script"))).run();
				db.update(productions).set({
					state: "SCRIPTING",
					currentStep: "script",
					error: null,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				log(id, "info", "Geração do roteiro iniciada.", "script");
				const current = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				const channel = db.select().from(channels).where((0, eq)(channels.id, current.channelId)).get();
				const mold = db.select().from(molds).where((0, eq)(molds.id, current.moldId)).get();
				if (!channel || !mold) throw new Error("Canal ou molde não encontrado.");
				const researchOutput = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).get()?.output;
				const provider = researchOutput?.provider ?? "anthropic";
								const controller = new AbortController();
				aborters.set(id, controller);
				const keys = await getCredentials();
				keys.openrouterModel = researchOutput?.providerModel || "openrouter/free";
				keys.customModel = researchOutput?.providerModel || undefined;
				if (researchOutput?.providerSelection?.manual && researchOutput.providerSelection.localAgentId) keys.localAgents = (keys.localAgents || []).filter((agent) => agent.id === researchOutput.providerSelection.localAgentId);
				if (cancelled.has(id)) return;
				const scriptContext = {
					providerModel: researchOutput?.providerModel,
					topic: current.topic,
					targetMinutes: current.targetMinutes,
					language: current.language,
					extraInstructions: current.extraInstructions,
					channel: { name: channel.name, niche: channel.niche },
					mold: { name: mold.name, description: mold.description, profile: mold.profile }
				};
				const autoMode = Boolean(researchOutput?.autoMode);
				const providerOrder = researchOutput?.providerSelection?.manual ? [provider] : [...new Set([provider, "openrouter", "deepseek", "anthropic", "openai", ...(keys.customProviders || []).filter((item) => item.models?.some((model) => model.selected)).map((item) => "custom_" + item.id)])];
				let result = null;
				let usedProvider = provider;
				const providerErrors = [];
				for (const candidate of providerOrder) {
					try {
						log(id, "info", "Tentando gerar roteiro com " + candidate + ".", "script");
						result = await generateScript(candidate, keys, scriptContext, controller.signal);
						usedProvider = candidate;
						break;
					} catch (providerError) {
						if (controller.signal.aborted) throw providerError;
						const reason = providerError instanceof Error ? providerError.message : String(providerError);
						providerErrors.push(candidate + ": " + reason);
						if (providerOrder.indexOf(candidate) < providerOrder.length - 1) log(id, "warn", candidate + " não concluiu o roteiro. Tentando o próximo provedor automaticamente. Motivo: " + reason, "script");
					}
				}
				if (!result) throw new Error("Nenhuma IA conseguiu gerar um roteiro válido. " + providerErrors.join(" | "));
				if (usedProvider !== provider) {
					const researchStep = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).get();
					if (researchStep?.output) db.update(productionSteps).set({ output: { ...researchStep.output, provider: usedProvider } }).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).run();
					log(id, "info", "Roteiro concluído usando " + usedProvider + " após fallback automático.", "script");
				}
				if (cancelled.has(id)) return;
				const isPaused = paused.has(id) || Boolean(db.select().from(productions).where((0, eq)(productions.id, id)).get()?.paused);
				db.update(productions).set({
					script: result.script,
					state: isPaused ? "PENDING" : autoMode ? "APPROVED" : "READY_FOR_REVIEW",
					approvedAt: autoMode ? /* @__PURE__ */ new Date() : null,
					paused: isPaused,
					currentStep: "script",
					progress: 35,
					error: null,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				db.update(productionSteps).set({
					status: "done",
					output: {
						script: result.script,
						provider: usedProvider,
						model: result.model,
						inputTokens: result.inputTokens,
						outputTokens: result.outputTokens
					},
					finishedAt: /* @__PURE__ */ new Date(),
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "script"))).run();
				db.insert(apiUsage).values({
					provider: usedProvider,
					model: result.model,
					operation: "script-generation",
					inputTokens: result.inputTokens,
					outputTokens: result.outputTokens,
					productionId: id
				}).run();
				log(id, "info", isPaused ? "Roteiro concluído e salvo. Produção pausada antes da próxima etapa." : autoMode ? `Roteiro validado: ${result.script.estimatedWords} palavras · ${result.model}. Modo automático ativo; seguindo para planejamento audiovisual.` : `Roteiro criado e validado: ${result.script.estimatedWords} palavras · ${result.model}. Aguardando aprovação.`, "script");
				if (!isPaused && autoMode) queueMicrotask(() => schedulePlanning(id));
			} catch (error) {
				const latest = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!cancelled.has(id) && (paused.has(id) || Boolean(latest?.paused))) {
					db.update(productionSteps).set({
						status: "pending",
						error: null,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "script"))).run();
					db.update(productions).set({
						state: "PENDING",
						paused: true,
						currentStep: "script",
						error: null,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "warn", "Geração interrompida para pausar. O roteiro será refeito ao continuar.", "script");
				} else if (!cancelled.has(id)) {
					const message = error instanceof Error ? error.message : "Falha desconhecida ao gerar roteiro.";
					db.update(productionSteps).set({
						status: "failed",
						error: message,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "script"))).run();
					db.update(productions).set({
						state: "FAILED",
						error: message,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "error", message, "script");
				}
			} finally {
				workers.delete(id);
				aborters.delete(id);
				cancelled.delete(id);
			}
		})();
		workers.set(id, worker);
		await Promise.resolve();
	}
	async function runPlanning(id) {
		if (workers.has(id)) return;
		const worker = (async () => {
			try {
				const current = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!current || current.state === "CANCELLED" || current.paused || paused.has(id)) return;
				if (!current.script) throw new Error("O roteiro aprovado não foi encontrado.");
				const channel = db.select().from(channels).where((0, eq)(channels.id, current.channelId)).get();
				const mold = db.select().from(molds).where((0, eq)(molds.id, current.moldId)).get();
				if (!channel || !mold) throw new Error("Canal ou molde não encontrado.");
				const researchOutput = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).get()?.output;
				const provider = researchOutput?.provider ?? "anthropic";
								const controller = new AbortController();
				aborters.set(id, controller);
				const keys = await getCredentials();
				keys.openrouterModel = researchOutput?.providerModel || "openrouter/free";
				keys.customModel = researchOutput?.providerModel || undefined;
				if (researchOutput?.providerSelection?.manual && researchOutput.providerSelection.localAgentId) keys.localAgents = (keys.localAgents || []).filter((agent) => agent.id === researchOutput.providerSelection.localAgentId);
				const autoMode = Boolean(researchOutput?.autoMode);
				let selectedVoiceId = researchOutput?.voiceId ?? null;
				let selectedVoiceName = researchOutput?.voiceName ?? null;
				let voiceDecision = researchOutput?.voiceDecision ?? null;
				if (autoMode && researchOutput?.autoVoice !== false && !researchOutput?.voiceDecision) {
					const availableVoices = (await listVoices()).filter((voice) => voice.eligible === true);
					if (!availableVoices.length) throw new Error("Nenhuma voz compatível com o plano atual da ElevenLabs está disponível. Escolha uma voz permitida ou verifique sua conta.");
					const voiceSystem = "Você é diretor de casting de voz para narração. Escolha UMA voz somente da lista fornecida. Considere idioma, sotaque, idade vocal, gênero quando relevante ao briefing, tom, ritmo, nicho e tema. Nunca invente IDs, nunca escolha itens fora da lista. Retorne apenas JSON: {voiceId:string,reason:string}. A razão deve ser curta e específica.";
					const voiceContext = {
						tema: current.topic, titulo: current.script?.title, gancho: current.script?.hook,
						canal: { nome: channel.name, nicho: channel.niche, idioma: channel.language },
						idiomaDaNarracao: current.language,
						molde: { nome: mold.name, descricao: mold.description, perfil: mold.profile?.narrative },
						vozesPermitidas: availableVoices.map((voice) => ({
							voiceId: voice.voiceId, name: voice.name, category: voice.category,
							description: voice.description, labels: voice.labels
						}))
					};
					try {
						log(id, "info", "IA avaliando " + availableVoices.length + " vozes liberadas para a conta e o tema.", "audio");
						const decision = await generateStructured(provider, keys, voiceSystem, JSON.stringify(voiceContext), controller.signal, 500);
						const choice = decision.value && typeof decision.value === "object" ? decision.value : {};
						const selected = availableVoices.find((voice) => voice.voiceId === choice.voiceId);
						if (!selected) throw new Error("A IA indicou uma voz que não pertence à lista permitida.");
						selectedVoiceId = selected.voiceId;
						selectedVoiceName = selected.name;
						voiceDecision = typeof choice.reason === "string" ? choice.reason.slice(0, 300) : "Compatibilidade com o idioma e o tema.";
					} catch (voiceError) {
						if (controller.signal.aborted) throw voiceError;
						const fallback = availableVoices.find((voice) => voice.category === "premade") ?? availableVoices[0];
						selectedVoiceId = fallback.voiceId;
						selectedVoiceName = fallback.name;
						voiceDecision = "Escolha segura automática: a IA não confirmou uma opção válida; usada uma voz permitida da conta.";
						log(id, "warn", "A seleção de voz pela IA não retornou uma opção válida. Aplicada voz permitida de segurança: " + fallback.name + ".", "audio");
					}
					const latestResearch = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).get();
					if (latestResearch?.output) db.update(productionSteps).set({ output: { ...latestResearch.output, voiceId: selectedVoiceId, voiceName: selectedVoiceName, voiceDecision } }).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).run();
					log(id, "info", "Escolha da IA: voz " + selectedVoiceName + ". Motivo: " + voiceDecision, "audio");
				}
				if (autoMode && !selectedVoiceId) throw new Error("A produção automática precisa selecionar uma voz permitida antes de gerar o áudio.");
				const profile = mold.profile;
				const visualStyleBrief = [
					`MOLDE: ${mold.name}. ${mold.description ?? ""}`,
					`ESTILO VISUAL DO PERFIL: ${profile.notes ?? ""}`,
					`PALETA OBRIGATÓRIA: ${(profile.visuals?.palette ?? []).join(", ") || "manter coerência com o molde"}`,
					`TRATAMENTO DE COR: ${profile.visuals?.colorGrade ?? "none"}`,
					`ELEMENTOS VISUAIS: ${(profile.visuals?.overlays ?? []).join(", ") || "sem elementos extras não solicitados"}`,
					`INSTRUÇÕES ESPECÍFICAS DO USUÁRIO: ${current.extraInstructions ?? "nenhuma"}`,
					"REGRA DE FIDELIDADE ÀS REFERÊNCIAS: reproduza de forma consistente a linguagem de edição observável no perfil e nas anotações das referências — ritmo dos cortes, duração média dos planos, enquadramento, movimentos de câmera, composição, paleta, contraste, tipografia/legendas, transições, densidade de elementos e atmosfera. Essas decisões têm prioridade sobre escolhas genéricas do modelo.",
					"Não basta copiar apenas a paleta ou usar cortes rápidos: cada cena deve seguir a mesma lógica audiovisual das referências. Varie os assuntos e imagens para corresponder à narração deste vídeo, mantendo o padrão visual e de montagem. Não reutilize cenas, roteiros, logos, personagens ou elementos exclusivos das referências."
				].join("\\n");
				const sceneStep = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "scenes"))).get();
				let scenePlan;
				if (sceneStep?.status === "done" && sceneStep.output) {
					const cached = sceneStep.output.scenePlan;
					scenePlan = normalizeSceneIndexes(ScenePlanSchema.parse(normalizeScenePlanPayload(cached)));
					db.update(productionSteps).set({ output: {
						...sceneStep.output,
						scenePlan
					} }).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "scenes"))).run();
				} else {
					db.update(productionSteps).set({
						status: "running",
						attempts: (sceneStep?.attempts ?? 0) + 1,
						startedAt: /* @__PURE__ */ new Date(),
						finishedAt: null,
						error: null
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "scenes"))).run();
					db.update(productions).set({
						state: "SCRIPTING",
						currentStep: "scenes",
						progress: 48,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "info", "Dividindo o roteiro localmente em blocos curtos. Esta etapa não usa IA nem exige processamento pesado do computador.", "scenes");
					const actualWords = [
						current.script.hook,
						...current.script.sections.map((section) => section.text),
						current.script.outro
					].filter(Boolean).join(" ").trim().split(/\s+/).filter(Boolean).length;
					const expectedWords = Math.round(current.targetMinutes * 130);
					if (actualWords < expectedWords * .65) log(id, "warn", "O roteiro tem " + actualWords + " palavras, abaixo das aproximadamente " + expectedWords + " esperadas para " + current.targetMinutes + " minutos. As cenas serão dimensionadas pelo texto real para evitar cenas vazias e duração artificial.", "scenes");
					scenePlan = buildScenePlanFromScript(current.script);
					if (scenePlan.scenes.length > 150) throw new Error("O roteiro gerou mais de 150 cenas. Reduza a duração ou divida o conteúdo em partes.");
					db.update(productionSteps).set({
						status: "done",
						output: {
							scenePlan,
							model: "CZAR local scene splitter",
							inputTokens: 0,
							outputTokens: 0
						},
						finishedAt: /* @__PURE__ */ new Date(),
						error: null
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "scenes"))).run();
					db.update(productions).set({
						progress: 53,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "info", scenePlan.scenes.length + " cenas divididas localmente sem chamar modelo de IA. " + actualWords + " palavras preservadas.", "scenes");
				}
				if (cancelled.has(id)) return;
				if (paused.has(id) || Boolean(db.select().from(productions).where((0, eq)(productions.id, id)).get()?.paused)) {
					db.update(productions).set({
						state: "PENDING",
						paused: true,
						currentStep: "scenes",
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					return;
				}
				const visualStep = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "visual_plan"))).get();
				if (visualStep?.status === "done" && visualStep.output) {
					const cachedVisual = visualStep.output.visualPlan;
					const normalizedVisual = normalizeSceneIndexes(VisualPlanSchema.parse(normalizeVisualPlanPayload(cachedVisual, scenePlan)));
					if (normalizedVisual.scenes.length !== scenePlan.scenes.length) throw new Error("O plano visual salvo não corresponde à quantidade de cenas do roteiro.");
					db.update(productionSteps).set({ output: {
						...visualStep.output,
						visualPlan: normalizedVisual
					} }).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "visual_plan"))).run();
					db.update(productions).set({
						state: "READY_FOR_AUDIO",
						currentStep: "visual_plan",
						progress: 65,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					queueMicrotask(() => scheduleAudio(id));
					return;
				}
				db.update(productionSteps).set({
					status: "running",
					attempts: (visualStep?.attempts ?? 0) + 1,
					startedAt: /* @__PURE__ */ new Date(),
					finishedAt: null,
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "visual_plan"))).run();
				db.update(productions).set({
					state: "SCRIPTING",
					currentStep: "visual_plan",
					progress: 56,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				log(id, "info", autoMode && provider === "openrouter" ? "Criando direção visual em chamadas individuais por cena para manter as respostas do OpenRouter dentro do limite do modelo." : autoMode && provider === "local" ? "Criando direção visual uma cena por chamada e usando os modelos locais ativos em sequência." : "Criando direção visual cena a cena com buscas em português e inglês.", "visual_plan");
				const visualSystem = "Você é diretor de arte, diretor de fotografia e supervisor de continuidade visual. O ESTILO VISUAL informado pelo usuário é uma regra obrigatória, não uma sugestão. Não escolha mídia genérica só porque representa o assunto. Cada cena deve preservar a estética pedida: técnica (fotografia, ilustração, 3D, animação, arquivo etc.), época, materiais, iluminação, paleta, textura, enquadramento e atmosfera. As consultas devem combinar o objeto e a ação exatos da cena com os descritores do estilo obrigatório; nunca pesquisar só o assunto isolado. Não misture estilos incompatíveis entre cenas. Se o estilo for cartoon/3D/anime/ilustração, não sugerir fotografia realista. Se for documental/fotorrealista, não sugerir ilustração. Não inclua texto dentro da imagem. Varie enquadramentos sem quebrar a identidade visual. Para cada cena gere até 2 consultas concretas em inglês e 2 em português, específicas e diferentes, já contendo os descritores visuais relevantes. Responda apenas JSON no formato {scenes:[{index:number,visualIntent:string,mediaKind:\"video\"|\"image\",queriesPt:string[],queriesEn:string[],motion:\"none\"|\"zoom_in\"|\"zoom_out\"|\"pan_left\"|\"pan_right\"|\"pan_up\"|\"pan_down\",transitionIn:\"cut\"|\"fade\"|\"slide_left\"|\"slide_right\"|\"zoom\"|\"wipe\"|\"dip_to_black\"}]}. Uma entrada por cena, mesma ordem e índices iniciando em zero.";
				const visualScenes = [];
				const visualProvidersUsed = new Set();
				let activeVisualProvider = provider;
				const unavailableVisualProviders = new Set();
				let visualModel = provider === "deepseek" ? "deepseek-flash" : provider === "openai" ? "gpt-4.1" : provider === "openrouter" ? keys.openrouterModel : "claude-sonnet-4-5";
				let visualInputTokens = 0, visualOutputTokens = 0;
				const visualBatchSize = autoMode && (provider === "openrouter" || provider === "local") ? 1 : 4;
				for (let offset = 0; offset < scenePlan.scenes.length; offset += visualBatchSize) {
					if (cancelled.has(id)) return;
					if (paused.has(id) || Boolean(db.select().from(productions).where((0, eq)(productions.id, id)).get()?.paused)) return;
					const batch = scenePlan.scenes.slice(offset, offset + visualBatchSize);
					const batchPlan = { scenes: batch.map((scene, index) => ({
						...scene,
						index
					})) };
					const batchNumber = Math.floor(offset / visualBatchSize) + 1;
					const batchTotal = Math.ceil(scenePlan.scenes.length / visualBatchSize);
					log(id, "info", "Direção visual: lote " + batchNumber + "/" + batchTotal + " · cenas " + (offset + 1) + "–" + (offset + batch.length) + " de " + scenePlan.scenes.length + ".", "visual_plan");
					const visualPrompt = JSON.stringify({
						cenas: batchPlan.scenes,
						estiloVisualObrigatorio: visualStyleBrief,
						criteriosDeFidelidade: ["Aderência direta ao assunto narrado nesta cena; não usar imagens apenas vagamente relacionadas.", "Reproduzir a linguagem visual e a montagem definida pelo molde/referências, não um estilo genérico.", "Preservar enquadramento, atmosfera, paleta, contraste, ritmo, movimento e transições consistentes entre cenas.", "Se uma mídia não representar claramente a narração, rejeitá-la em vez de preencher com material aleatório."],
						perfilCompleto: profile,
						instrucoesDoUsuario: current.extraInstructions ?? "",
						perfilVisual: profile.visuals,
						perfilCamera: profile.camera,
						transicoes: profile.transitions,
						idioma: current.language
					});
					const visualProviderOrder = researchOutput?.providerSelection?.manual
						? [provider]
						: getVisualProviderFallbackOrder(autoMode, autoMode ? activeVisualProvider : provider, keys, [...unavailableVisualProviders]);
					const configuredProviders = visualProviderOrder.map((id) => ({ id, key: keys[VISUAL_PROVIDER_KEY[id]] }));
					let result = null;
					const batchErrors = [];
					for (const candidate of configuredProviders) {
						let candidateError = null;
						for (let attempt = 1; attempt <= (autoMode ? 1 : 3); attempt++) {
							try {
								if (candidate.id !== provider || attempt > 1) log(id, "warn", "Plano visual · lote " + batchNumber + ": tentativa " + attempt + "/3 com " + candidate.id + ".", "visual_plan");
								result = await generateStructured(candidate.id, keys, visualSystem, visualPrompt, controller.signal, autoMode && candidate.id === "openrouter" ? 1800 : 3600);
								visualProvidersUsed.add(candidate.id);
								if (candidate.id !== provider) log(id, "warn", "A direção visual deste lote foi concluída com " + candidate.id + " após falha de " + provider + ".", "visual_plan");
								break;
							} catch (attemptError) {
								if (controller.signal.aborted) throw attemptError;
							candidateError = attemptError;
							const message = attemptError instanceof Error ? attemptError.message : String(attemptError);
							const transient = /HTTP 429|HTTP 500|HTTP 502|HTTP 503|HTTP 504|UNAVAILABLE|overloaded|high demand|temporar|rate.?limit/i.test(message);
							if (!transient || attempt === 3) break;
							await new Promise((resolve) => setTimeout(resolve, 1200 * attempt));
						}
						if (result) break;
					}
					if (!result) {
						batchErrors.push(candidate.id + ": " + (candidateError instanceof Error ? candidateError.message : String(candidateError)));
						log(id, "warn", candidate.id + " não conseguiu concluir o lote " + batchNumber + ". " + batchErrors[batchErrors.length - 1], "visual_plan");
					}
					}
					if (!result) throw new Error("Nenhum provedor configurado conseguiu concluir o lote visual " + batchNumber + ". " + batchErrors.join(" | "));
					const envelope = result.value && typeof result.value === "object" ? result.value : {};
					const payload = envelope.visualPlan && typeof envelope.visualPlan === "object" ? envelope.visualPlan : envelope;
					const parsed = VisualPlanSchema.safeParse(normalizeVisualPlanPayload(result.value, batchPlan));
					if (!parsed.success) throw new Error("Plano visual inválido no lote " + batchNumber + ": " + parsed.error.issues.slice(0, 5).map((i) => i.path.join(".") + " " + i.message).join("; "));
					visualScenes.push(...parsed.data.scenes.map((scene, index) => ({
						...scene,
						index: offset + index
					})));
					visualModel = result.model;
					visualInputTokens += result.inputTokens;
					visualOutputTokens += result.outputTokens;
					const batchProgress = 56 + (offset + batch.length) / scenePlan.scenes.length * 8;
					db.update(productions).set({
						progress: batchProgress,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
				}
				const visualPlan = normalizeSceneIndexes({ scenes: visualScenes });
				if (visualPlan.scenes.length !== scenePlan.scenes.length) throw new Error("O plano visual deve corresponder exatamente a todas as cenas, na mesma ordem.");
				const visualResult = {
					model: visualModel,
					inputTokens: visualInputTokens,
					outputTokens: visualOutputTokens
				};
				const shouldPause = paused.has(id) || Boolean(db.select().from(productions).where((0, eq)(productions.id, id)).get()?.paused);
				db.update(productionSteps).set({
					status: "done",
					output: {
						visualPlan,
						model: visualResult.model,
						providers: [...visualProvidersUsed],
						inputTokens: visualResult.inputTokens,
						outputTokens: visualResult.outputTokens
					},
					finishedAt: /* @__PURE__ */ new Date(),
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "visual_plan"))).run();
				db.insert(apiUsage).values({
					provider: [...visualProvidersUsed].join(","),
					model: visualResult.model,
					operation: "visual-planning",
					inputTokens: visualResult.inputTokens,
					outputTokens: visualResult.outputTokens,
					productionId: id
				}).run();
				db.update(productions).set({
					state: shouldPause ? "PENDING" : "READY_FOR_AUDIO",
					paused: shouldPause,
					currentStep: "visual_plan",
					progress: 65,
					error: null,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				log(id, "info", "Decisões do plano visual: provedor(es) " + [...visualProvidersUsed].join(", ") + " · modelo final " + visualResult.model + ".", "visual_plan");
				log(id, "info", shouldPause ? "Plano visual concluído e salvo. Produção pausada antes da próxima etapa." : "Plano visual completo. Iniciando narração cena a cena.", "visual_plan");
				if (!shouldPause) queueMicrotask(() => scheduleAudio(id));
			} catch (error) {
				const latest = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!cancelled.has(id) && (paused.has(id) || Boolean(latest?.paused))) {
					const active = latest?.currentStep === "visual_plan" ? "visual_plan" : "scenes";
					db.update(productionSteps).set({
						status: "pending",
						error: null,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, active))).run();
					db.update(productions).set({
						state: "PENDING",
						paused: true,
						currentStep: active,
						error: null,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "warn", `Etapa ${active === "scenes" ? "de cenas" : "de direção visual"} interrompida para pausar. Será refeita ao continuar.`, active);
				} else if (!cancelled.has(id)) {
					const message = error instanceof Error ? error.message : "Falha desconhecida ao planejar as cenas.";
					const active = db.select().from(productions).where((0, eq)(productions.id, id)).get()?.currentStep ?? "scenes";
					db.update(productionSteps).set({
						status: "failed",
						error: message,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, active))).run();
					db.update(productions).set({
						state: "FAILED",
						error: message,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "error", message, active);
				}
			} finally {
				workers.delete(id);
				aborters.delete(id);
				cancelled.delete(id);
			}
		})();
		workers.set(id, worker);
		await Promise.resolve();
	}
	function schedulePlanning(id) {
		runPlanning(id);
	}
	async function runAudio(id) {
		if (workers.has(id)) return;
		const worker = (async () => {
			try {
				const current = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!current || current.state === "CANCELLED" || current.paused || paused.has(id)) return;
				const voiceId = (db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).get()?.output)?.voiceId;
				if (!voiceId) throw new Error("A produção ainda não tem uma voz de narração selecionada.");
				const allowedVoices = await listVoices();
				if (!allowedVoices.some((voice) => voice.voiceId === voiceId && voice.eligible === true)) {
					throw new Error("A voz salva não está mais liberada para o plano atual da ElevenLabs. Atualize a lista de vozes e escolha outra opção permitida.");
				}
				const plan = (db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "scenes"))).get()?.output)?.scenePlan;
				if (!plan?.scenes?.length) throw new Error("Plano de cenas não encontrado. Reexecute o planejamento audiovisual.");
				const audioStep = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "audio"))).get();
				const controller = new AbortController();
				aborters.set(id, controller);
				db.update(productionSteps).set({
					status: "running",
					attempts: (audioStep?.attempts ?? 0) + 1,
					startedAt: /* @__PURE__ */ new Date(),
					finishedAt: null,
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "audio"))).run();
				db.update(productions).set({
					state: "GENERATING_AUDIO",
					currentStep: "audio",
					progress: 68,
					error: null,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				const done = [];
				for (let i = 0; i < plan.scenes.length; i++) {
					if (cancelled.has(id)) return;
					if (db.select().from(sceneAssets).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.sceneIndex, i), (0, eq)(sceneAssets.role, "narration"))).all().length) {
						done.push(i);
						continue;
					}
					const text = plan.scenes[i].narration.trim();
					if (!text) throw new Error(`A cena ${i + 1} não possui texto para narrar.`);
					if (text.length > 5e3) throw new Error(`A narração da cena ${i + 1} excede 5.000 caracteres. Ajuste a divisão das cenas e tente novamente.`);
					log(id, "info", `Gerando voz da cena ${i + 1}/${plan.scenes.length}.`, "audio");
					const result = await generateNarration({
						text,
						voiceId,
						modelId: "eleven_multilingual_v2",
						settings: {
							stability: .5,
							similarityBoost: .75,
							style: 0,
							speakerBoost: true
						},
						productionId: id,
						signal: controller.signal
					});
					if (cancelled.has(id)) return;
					db.insert(sceneAssets).values({
						productionId: id,
						sceneIndex: i,
						assetId: result.asset.id,
						role: "narration",
						manual: false
					}).run();
					done.push(i);
					db.update(productions).set({
						progress: 68 + done.length / plan.scenes.length * 17,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					if (paused.has(id) || Boolean(db.select().from(productions).where((0, eq)(productions.id, id)).get()?.paused)) {
						db.update(productionSteps).set({
							status: "pending",
							output: { completedScenes: done },
							finishedAt: /* @__PURE__ */ new Date()
						}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "audio"))).run();
						db.update(productions).set({
							state: "PENDING",
							paused: true,
							currentStep: "audio",
							updatedAt: /* @__PURE__ */ new Date()
						}).where((0, eq)(productions.id, id)).run();
						return;
					}
				}
				db.update(productionSteps).set({
					status: "done",
					output: {
						completedScenes: done,
						voiceId,
						model: "eleven_multilingual_v2"
					},
					finishedAt: /* @__PURE__ */ new Date(),
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "audio"))).run();
				db.update(productions).set({
					state: "READY_FOR_ASSETS",
					currentStep: "audio",
					progress: 85,
					error: null,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				log(id, "info", `Narração gerada e vinculada às ${done.length} cenas. Iniciando busca automática de mídia.`, "audio");
			} catch (error) {
				const latest = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!cancelled.has(id) && (paused.has(id) || Boolean(latest?.paused))) {
					db.update(productionSteps).set({
						status: "pending",
						error: null,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "audio"))).run();
					db.update(productions).set({
						state: "PENDING",
						paused: true,
						currentStep: "audio",
						error: null,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "warn", "Narração interrompida para pausar. Áudios já concluídos foram preservados; a cena atual será refeita ao continuar.", "audio");
				} else if (!cancelled.has(id)) {
					const message = error instanceof Error ? error.message : "Falha ao gerar narração.";
					db.update(productionSteps).set({
						status: "failed",
						error: message,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "audio"))).run();
					db.update(productions).set({
						state: "FAILED",
						error: message,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "error", message, "audio");
				}
			} finally {
				workers.delete(id);
				aborters.delete(id);
				cancelled.delete(id);
				const latest = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (latest?.state === "READY_FOR_ASSETS" && latest.currentStep === "audio") scheduleAssets(id);
			}
		})();
		workers.set(id, worker);
		await Promise.resolve();
	}
	async function runAssets(id) {
		if (workers.has(id)) return;
		const worker = (async () => {
			try {
				const current = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!current || current.state === "CANCELLED" || current.paused || paused.has(id)) return;
				const sceneStep = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "scenes"))).get();
				const visualStep = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "visual_plan"))).get();
				const plan = (sceneStep?.output)?.scenePlan;
				const visualPlan = (visualStep?.output)?.visualPlan;
				const mold = db.select().from(molds).where((0, eq)(molds.id, current.moldId)).get();
				if (!plan?.scenes?.length || !visualPlan?.scenes?.length || !mold) throw new Error("Plano de cenas, plano visual ou molde não encontrado.");
				const step = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "assets"))).get();
				db.update(productionSteps).set({
					status: "running",
					attempts: (step?.attempts ?? 0) + 1,
					startedAt: /* @__PURE__ */ new Date(),
					finishedAt: null,
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "assets"))).run();
				db.update(productions).set({
					state: "GENERATING_ASSETS",
					currentStep: "assets",
					progress: 86,
					error: null,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				const completed = [];
				const selected = [];
				const targetPortrait = mold.resolution === "1080x1920";
				const orientation = targetPortrait ? "portrait" : "landscape";
				const usedMediaKeys = new Set(db.select({
					provider: assets.provider,
					providerAssetId: assets.providerAssetId
				}).from(sceneAssets).innerJoin(assets, (0, eq)(sceneAssets.assetId, assets.id)).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.role, "visual"))).all().map((item) => `${item.provider}:${item.providerAssetId ?? ""}`));
				for (let i = 0; i < visualPlan.scenes.length; i++) {
					if (cancelled.has(id)) return;
					const existing = db.select().from(sceneAssets).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.sceneIndex, i), (0, eq)(sceneAssets.role, "visual"))).all();
					const visual = visualPlan.scenes[i];
					const scene = plan.scenes.find((s) => s.index === visual.index);
					if (!scene) throw new Error(`Plano visual sem cena correspondente no índice ${i}.`);
					const semanticTerms = new Set([scene.narration, visual.visualIntent, ...visual.queriesPt, ...visual.queriesEn].join(" ").toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{4,}/g) ?? []);
					const stopWords = new Set(["para","como","essa","esse","esta","este","sobre","entre","quando","onde","their","with","from","that","this","into","over","under","video","footage","cinematic","scene"]);
					const score = (item, preferred) => {
						const ratio = item.width && item.height ? item.width / item.height : null;
						const orientationScore = ratio === null ? 0 : targetPortrait ? ratio < .9 ? 12 : -20 : ratio > 1.1 ? 12 : -20;
						const area = item.width && item.height ? Math.min(8, item.width * item.height / 1e6) : 0;
						const durationScore = item.kind === "video" && item.durationSec !== null ? Math.min(8, item.durationSec / 4) : 0;
						const metadata = [item.title, ...(item.tags ?? [])].join(" ").toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]{4,}/g) ?? [];
						const semanticMatches = new Set(metadata.filter((word) => semanticTerms.has(word) && !stopWords.has(word))).size;
						return { total: semanticMatches * 18 + (item.kind === preferred ? 12 : 0) + orientationScore + area + durationScore, semanticMatches };
					};
					const narrationAsset = db.select({ path: assets.path }).from(sceneAssets).innerJoin(assets, (0, eq)(sceneAssets.assetId, assets.id)).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.sceneIndex, i), (0, eq)(sceneAssets.role, "narration"))).get();
					let visualDuration = scene.approxDurationSec;
					if (narrationAsset?.path && existsSync(narrationAsset.path)) try {
						visualDuration = await probeDuration(narrationAsset.path);
					} catch {}
					const targetCount = 1;
					if (existing.length >= targetCount) {
						completed.push(i);
						continue;
					}
					const preferred = "video";
					const styleProfile = mold.profile;
					const styleSearchTerms = [styleProfile.notes, ...(styleProfile.visuals?.palette ?? []), styleProfile.visuals?.colorGrade].filter(Boolean).join(" ").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 5).join(" ");
					const sceneSubjectQuery = [scene.narration, visual.visualIntent, styleSearchTerms].filter(Boolean).join(" ").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim().split(" ").slice(0, 16).join(" ");
					const queries = [
						sceneSubjectQuery,
						...visual.queriesEn,
						...visual.queriesPt,
						visual.visualIntent
					].map((q) => q.trim()).filter(Boolean).filter((q, index, list) => list.indexOf(q) === index).slice(0, 4);
					const selectedQuery = queries[0] ?? visual.visualIntent;
					const gather = async (kind) => {
						const pool = [];
						for (const query of queries) {
							if (cancelled.has(id)) return pool;
							const found = await searchMedia({
								query,
								provider: "all",
								kind,
								orientation,
								page: 1,
								perPage: 18
							});
							pool.push(...found);
							if (pool.length >= targetCount * 3) break;
						}
						return pool;
					};
					let candidates = await gather(preferred);
					if (candidates.length === 0) {
						log(id, "warn", "Cena " + (i + 1) + ": nenhum clipe de vídeo compatível foi encontrado. Tentando imagem contextual como último recurso.", "assets");
						candidates.push(...await gather("image"));
					}
					const unique = /* @__PURE__ */ new Map();
					for (const candidate of candidates) {
						const key = `${candidate.provider}:${candidate.providerAssetId}`;
						if (!usedMediaKeys.has(key) && !unique.has(key)) unique.set(key, candidate);
					}
					candidates = [...unique.values()].sort((a, b) => score(b, preferred).total - score(a, preferred).total);
					if (candidates.length && score(candidates[0], preferred).semanticMatches === 0) candidates = [];
					if (!candidates.length && existing.length === 0) {
						const fallbackQuery = [visual.visualIntent, scene.narration].filter(Boolean).join(" ").replace(/[^\p{L}\p{N} ]/gu," ").split(/\s+/).filter(word=>word.length>3).slice(0,7).join(" ");
						if (fallbackQuery) {
							try {
								const fallback = await searchMedia({query:fallbackQuery,provider:"all",kind:"image",orientation,page:1,perPage:24});
								candidates = fallback.filter((item) => score(item, "image").semanticMatches > 0).sort((a,b) => score(b,"image").total-score(a,"image").total);
							} catch (fallbackError) { log(id,"warn","Busca alternativa da cena " + (i+1) + " falhou: " + (fallbackError instanceof Error?fallbackError.message:String(fallbackError)),"assets"); }
						}
						if (!candidates.length) {
							throw new Error(`Cena ${i + 1}: não encontrei mídia compatível com o conteúdo e o estilo visual exigido pelo molde. O CZAR interrompeu esta etapa em vez de usar uma imagem aleatória. Ajuste a direção visual ou gere uma imagem original para esta cena.`);
						}
					}
					let added = 0;
					for (const candidate of candidates) {
						if (existing.length + added >= targetCount) break;
						if (cancelled.has(id)) return;
						try {
							log(id, "info", `Baixando visual ${existing.length + added + 1}/${targetCount} da cena ${i + 1}/${visualPlan.scenes.length} em ${candidate.provider}.`, "assets");
							const downloaded = await downloadMedia(candidate);
							const mediaKey = `${downloaded.asset.provider}:${candidate.providerAssetId}`;
							if (usedMediaKeys.has(mediaKey)) continue;
							db.insert(sceneAssets).values({
								productionId: id,
								sceneIndex: i,
								assetId: downloaded.asset.id,
								role: "visual",
								query: selectedQuery,
								manual: false
							}).run();
							usedMediaKeys.add(mediaKey);
							selected.push({
								sceneIndex: i,
								assetId: downloaded.asset.id,
								provider: downloaded.asset.provider,
								kind: downloaded.asset.kind,
								query: selectedQuery,
								duplicate: downloaded.duplicate
							});
							added++;
							db.update(productions).set({
								progress: 86 + (i + (existing.length + added) / targetCount) / visualPlan.scenes.length * 9,
								updatedAt: /* @__PURE__ */ new Date()
							}).where((0, eq)(productions.id, id)).run();
							if (paused.has(id) || Boolean(db.select().from(productions).where((0, eq)(productions.id, id)).get()?.paused)) {
								db.update(productionSteps).set({
									status: "pending",
									output: {
										completedScenes: completed,
										selectedMedia: selected
									},
									finishedAt: /* @__PURE__ */ new Date()
								}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "assets"))).run();
								db.update(productions).set({
									state: "PENDING",
									paused: true,
									currentStep: "assets",
									updatedAt: /* @__PURE__ */ new Date()
								}).where((0, eq)(productions.id, id)).run();
								return;
							}
						} catch (error) {
							log(id, "warn", `Candidato de mídia ignorado na cena ${i + 1}: ${error instanceof Error ? error.message : "falha no download"}`, "assets");
						}
					}
					if (existing.length + added === 0) throw new Error(`Cena ${i + 1}: os resultados encontrados não puderam ser baixados. A montagem foi bloqueada para não produzir uma cena sem visual.`);
					if (existing.length + added < targetCount) log(id, "warn", `Cena ${i + 1}: foram encontrados apenas ${existing.length + added} visuais distintos; a montagem continuará com os recursos disponíveis.`, "assets");
					completed.push(i);
				}
				db.update(productionSteps).set({
					status: "done",
					output: {
						completedScenes: completed,
						selectedMedia: selected
					},
					finishedAt: /* @__PURE__ */ new Date(),
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "assets"))).run();
				db.update(productions).set({
					state: "READY_FOR_ASSETS",
					currentStep: "assets",
					progress: 95,
					error: null,
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(productions.id, id)).run();
				log(id, "info", `Mídia baixada e vinculada às ${completed.length} cenas. Revise os recursos antes da montagem.`, "assets");
			} catch (error) {
				const latest = db.select().from(productions).where((0, eq)(productions.id, id)).get();
				if (!cancelled.has(id) && (paused.has(id) || Boolean(latest?.paused))) {
					db.update(productionSteps).set({
						status: "pending",
						error: null,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "assets"))).run();
					db.update(productions).set({
						state: "PENDING",
						paused: true,
						currentStep: "assets",
						error: null,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "warn", "Busca de mídia interrompida para pausar. Recursos já baixados foram preservados; a tarefa atual será refeita ao continuar.", "assets");
				} else if (!cancelled.has(id)) {
					const message = error instanceof Error ? error.message : "Falha ao buscar mídia para as cenas.";
					db.update(productionSteps).set({
						status: "failed",
						error: message,
						finishedAt: /* @__PURE__ */ new Date()
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "assets"))).run();
					db.update(productions).set({
						state: "FAILED",
						error: message,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					log(id, "error", message, "assets");
				}
			} finally {
				workers.delete(id);
				aborters.delete(id);
				cancelled.delete(id);
			}
		})();
		workers.set(id, worker);
		await Promise.resolve();
	}
	function scheduleAssets(id) {
		runAssets(id);
	}
	function scheduleAudio(id) {
		runAudio(id);
	}
	function schedule(id) {
		runScript(id);
	}
	return {
		recoverInterrupted,
		async listChannels() {
			const rows = db.select().from(channels).orderBy(channels.name).all();
			const refreshed = await Promise.all(rows.map(async (channel) => {
				const settings = { ...(channel.productionSettings ?? {}) };
				const avatarUrl = typeof settings.avatarUrl === 'string' ? settings.avatarUrl : '';
				if (!avatarUrl || typeof settings.youtubeAvatarDataUrl === 'string') return channel;
				try {
					const parsed = new URL(avatarUrl);
					if (parsed.protocol !== 'https:' || !['yt3.ggpht.com', 'yt3.googleusercontent.com'].includes(parsed.hostname)) return channel;
					const response = await fetch(avatarUrl, { signal: AbortSignal.timeout(8000), headers: { accept: 'image/*' } });
					if (!response.ok) return channel;
					const contentType = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
					if (!/^image\/(jpeg|png|webp|gif)$/i.test(contentType)) return channel;
					const bytes = Buffer.from(await response.arrayBuffer());
					if (!bytes.length || bytes.length > 2 * 1024 * 1024) return channel;
					settings.youtubeAvatarDataUrl = 'data:' + contentType + ';base64,' + bytes.toString('base64');
					const [updated] = db.update(channels).set({ productionSettings: settings, updatedAt: new Date() }).where(eq(channels.id, channel.id)).returning().all();
					return updated ?? { ...channel, productionSettings: settings };
				} catch {
					return channel;
				}
			}));
			return refreshed;
		},
		createChannel(input) {
			const [created] = db.insert(channels).values({
				name: input.name.trim(),
				niche: (input.niche ?? "").trim(),
				language: input.language ?? "pt-BR",
				country: input.country ?? "BR",
				defaultMoldId: input.defaultMoldId ?? null
			}).returning().all();
			return created;
		},
		updateChannel(input) {
			const channel = db.select().from(channels).where((0, eq)(channels.id, input.id)).get();
			if (!channel) throw new Error("Canal não encontrado.");
			if (input.avatarDataUrl !== null && ![
				"data:image/jpeg;base64,",
				"data:image/png;base64,",
				"data:image/webp;base64,"
			].some((prefix) => input.avatarDataUrl?.startsWith(prefix))) throw new Error("Imagem de perfil inválida.");
			const settings = { ...channel.productionSettings ?? {} };
			if (input.avatarDataUrl) settings.avatarDataUrl = input.avatarDataUrl;
			else delete settings.avatarDataUrl;
			const [updated] = db.update(channels).set({
				productionSettings: settings,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(channels.id, input.id)).returning().all();
			return updated;
		},
		listMolds() {
			return db.select({
				id: molds.id,
				name: molds.name,
				description: molds.description,
				resolution: molds.resolution,
				fps: molds.fps
			}).from(molds).orderBy(molds.name).all();
		},
		listIdeas(channelId) {
			return db.select({
				id: ideas.id,
				title: ideas.title,
				status: ideas.status
			}).from(ideas).where(channelId ? (0, and)((0, eq)(ideas.status, "queued"), (0, or)((0, eq)(ideas.channelId, channelId), (0, isNull)(ideas.channelId))) : (0, eq)(ideas.status, "queued")).orderBy((0, desc)(ideas.createdAt)).all();
		},
		list() {
			return db.select().from(productions).orderBy((0, desc)(productions.updatedAt)).limit(100).all().map((p) => snapshot(p.id));
		},
		async delete(id) {
			const production = db.select().from(productions).where((0, eq)(productions.id, id)).get();
			if (!production) throw new Error("Produção não encontrada.");
			if (production.state !== "CANCELLED" && production.state !== "FAILED" && production.state !== "COMPLETED" && production.state !== "QUALITY_CHECK") throw new Error("Pause ou cancele a produção antes de excluir.");
			if (workers.has(id)) throw new Error("Aguarde a finalização da tarefa antes de excluir esta produção.");
			if (db.select({ id: publications.id }).from(publications).where((0, eq)(publications.productionId, id)).get()) throw new Error("Esta produção possui registro de publicação. Preserve o histórico e remova o vínculo de publicação antes de excluir.");
			const assetRows = db.select({id:assets.id,path:assets.path}).from(sceneAssets).innerJoin(assets,(0,eq)(sceneAssets.assetId,assets.id)).where((0,eq)(sceneAssets.productionId,id)).all();
			const thumbRows = db.select().from(thumbnails).where((0,eq)(thumbnails.productionId,id)).all();
			const ownFiles = [production.videoPath,production.previewPath,...thumbRows.map(item=>item.path)].filter(Boolean);
			const videoRoot = resolve(process.env.CZAR_OUTPUT_DIR || join(process.env.HOME || "", "Movies", "CZAR"));
			const assetsRoot = resolve(process.env.CZAR_ASSETS_DIR || join(process.env.HOME || "", "Library", "Application Support", "czar", "assets"));
			const safeRemove = async (file, root) => { const target=resolve(file); const rel=relative(root,target); if(rel.startsWith("..")||isAbsolute(rel)) return false; if(existsSync(target)) await unlink(target).catch(()=>{}); return true; };
			for (const file of ownFiles) await safeRemove(file,videoRoot);
			db.transaction(() => { db.delete(productions).where((0,eq)(productions.id,id)).run(); });
			let orphanFilesRemoved=0;
			for (const item of assetRows) {
				const stillUsed=db.select({id:sceneAssets.id}).from(sceneAssets).where((0,eq)(sceneAssets.assetId,item.id)).get();
				if (stillUsed) continue;
				if (await safeRemove(item.path,assetsRoot)) { db.delete(assets).where((0,eq)(assets.id,item.id)).run(); orphanFilesRemoved++; }
			}
			return { removed: true, filesRemoved: ownFiles.length + orphanFilesRemoved };
		},
		get(id) {
			return snapshot(id);
		},
		create(input) {
			const channel = db.select().from(channels).where((0, eq)(channels.id, input.channelId)).get();
			const mold = db.select().from(molds).where((0, eq)(molds.id, input.moldId)).get();
			if (!channel) throw new Error("Selecione um canal válido.");
			if (!mold) throw new Error("Selecione um molde válido.");
			if (!input.autoMode && !input.voiceId) throw new Error("Selecione uma voz para a produção manual.");
			return snapshot(db.transaction(() => {
				const [p] = db.insert(productions).values({
					channelId: input.channelId,
					moldId: input.moldId,
					ideaId: input.ideaId ?? null,
					topic: input.topic.trim(),
					targetMinutes: input.targetMinutes ?? 8,
					language: input.language ?? "pt-BR",
					extraInstructions: input.extraInstructions ?? null,
					state: "PENDING",
					progress: 0
				}).returning().all();
				for (const step of PIPELINE_STEPS) db.insert(productionSteps).values({
					productionId: p.id,
					step,
					status: step === "research" ? "done" : "pending",
					output: step === "research" ? {
						provider: input.provider,
						providerModel: input.providerModel || "openrouter/free",
						...(input.providerSelection ? { providerSelection: input.providerSelection, provider: input.providerSelection.provider, providerModel: input.providerSelection.model } : {}),
						voiceId: input.voiceId ?? null,
						autoMode: Boolean(input.autoMode),
						autoVoice: Boolean(input.autoMode)
					} : null
				}).run();
				db.insert(productionLogs).values({
					productionId: p.id,
					level: "info",
					message: "Produção criada. Pronta para gerar o roteiro."
				}).run();
				if (input.ideaId) db.update(ideas).set({
					status: "in_production",
					updatedAt: /* @__PURE__ */ new Date()
				}).where((0, eq)(ideas.id, input.ideaId)).run();
				return p;
			}).id);
		},
		async start(id) {
			const p = snapshot(id);
			if (p.state !== "PENDING") throw new Error("Somente produções novas na fila podem ser iniciadas.");
			if (p.paused) throw new Error("Retome a produção antes de executar.");
			const researchStep = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).get();
			const researchOutput = researchStep?.output ?? {};
			if (researchOutput.autoMode && !researchOutput.providerSelection?.provider) {
				const keys = await getCredentials();
				keys.openrouterModel = researchOutput.providerModel || "openrouter/free";
				const priority = researchOutput.provider === "local" ? ["local"] : [...new Set([researchOutput.provider, "local", "anthropic", "openrouter", "openai", "deepseek", ...(keys.customProviders || []).filter((item) => item.models?.some((model) => model.selected)).map((item) => "custom_" + item.id)].filter(Boolean))];
				const labels = { local: "IA local", anthropic: "Claude · Anthropic", openrouter: "OpenRouter", openai: "ChatGPT · OpenAI", deepseek: "DeepSeek", ...(keys.customProviders || []).reduce((all,item)=>({...all,["custom_"+item.id]:item.name}),{}) };
				const candidates = priority.filter((candidate) => candidate === "local" ? Array.isArray(keys.localAgents) && keys.localAgents.some((agent) => agent.enabled) : candidate.startsWith("custom_") ? Boolean((keys.customProviders || []).find((item) => "custom_" + item.id === candidate && (item.apiKey || item.apiFormat === 'custom') && item.models?.some((model) => model.selected))) : Boolean(keys[candidate]));
				if (!candidates.length) throw new Error("Nenhuma IA está configurada. Adicione e teste uma chave na Central de IA antes de iniciar a produção automática.");
				log(id, "info", "Verificando as IAs configuradas antes de iniciar. A produção usará somente a melhor IA que responder ao teste.", "research");
				const tested = await Promise.all(candidates.map(async (candidate) => {
					try {
						const probe = await generateStructured(candidate, keys, "Responda somente com um objeto JSON válido contendo a propriedade ok com valor true. Não inclua texto fora do JSON.", "Teste rápido de disponibilidade do CZAR.", AbortSignal.timeout(20000), 768, "teste de disponibilidade");
						if (probe.value?.ok !== true) throw new Error("A resposta de teste não confirmou o formato esperado.");
						return { provider: candidate, ok: true, model: probe.model, message: "Teste de geração aprovado." };
					} catch (error) {
						return { provider: candidate, ok: false, model: null, message: (error instanceof Error ? error.message : String(error)).slice(0, 220) };
					}
				}));
				const selected = tested.find((item) => item.ok);
				for (const item of tested) log(id, item.ok ? "info" : "warn", labels[item.provider] + (item.ok ? " respondeu ao teste." : " indisponível: " + item.message), "research");
				if (!selected) throw new Error("Nenhuma das IAs configuradas passou no teste de geração. Verifique as chaves, cotas e modelos na Central de IA. " + tested.map((item) => labels[item.provider] + ": " + item.message).join(" | "));
				const selection = { provider: selected.provider, label: labels[selected.provider], model: selected.model, checkedAt: new Date().toISOString(), tested };
				db.update(productionSteps).set({ output: { ...researchOutput, provider: selected.provider, providerModel: selected.model, providerSelection: selection } }).where((0, eq)(productionSteps.id, researchStep.id)).run();
				log(id, "info", "IA selecionada para toda a produção: " + labels[selected.provider] + " (" + selected.model + "). Os outros provedores não serão usados como fallback nesta produção.", "research");
			}
			schedule(id);
			return {
				accepted: true,
				productionId: id
			};
		},
		pause(id) {
			const p = snapshot(id);
			if (![
				"SCRIPTING",
				"GENERATING_AUDIO",
				"GENERATING_ASSETS"
			].includes(p.state)) throw new Error("Só é possível pausar uma execução em andamento.");
			if (p.paused) return p;
			paused.add(id);
			db.update(productions).set({
				paused: true,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, id)).run();
			aborters.get(id)?.abort();
			log(id, "warn", "Pausa solicitada. A requisição atual está sendo interrompida; resultados e checkpoints já salvos serão preservados. A etapa interrompida será refeita ao continuar.", p.currentStep ?? null);
			return snapshot(id);
		},
		resume(id) {
			const p = snapshot(id);
			if (p.state === "CANCELLED" || p.state === "PUBLISHED" || p.state === "READY_FOR_AUDIO") throw new Error("Esta produção não pode ser retomada.");
			if (workers.has(id)) throw new Error("Aguarde a interrupção da etapa atual antes de continuar.");
			if (!p.paused) throw new Error("Esta produção não está pausada.");
			paused.delete(id);
			db.update(productions).set({
				paused: false,
				state: "PENDING",
				error: null,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, id)).run();
			log(id, "info", "Produção retomada.");
			if (p.currentStep === "assets") scheduleAssets(id);
			else if (p.currentStep === "audio") scheduleAudio(id);
			else if (p.approvedAt && p.script) schedulePlanning(id);
			else schedule(id);
			return snapshot(id);
		},
		cancel(id) {
			if (snapshot(id).state === "PUBLISHED") throw new Error("Uma produção publicada não pode ser cancelada.");
			if (workers.has(id)) {
				cancelled.add(id);
				aborters.get(id)?.abort();
			}
			db.update(productions).set({
				state: "CANCELLED",
				paused: false,
				error: null,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, id)).run();
			db.update(productionSteps).set({
				status: "skipped",
				finishedAt: /* @__PURE__ */ new Date()
			}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.status, "pending"))).run();
			db.update(productionSteps).set({
				status: "skipped",
				finishedAt: /* @__PURE__ */ new Date(),
				error: "Cancelada pelo usuário."
			}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.status, "running"))).run();
			log(id, "warn", "Produção cancelada pelo usuário.");
			return snapshot(id);
		},
		retry(id) {
			const p = snapshot(id);
			if (p.state !== "FAILED") throw new Error("Somente produções com falha podem ser reexecutadas.");
			db.update(productionSteps).set({
				status: "pending",
				error: null,
				finishedAt: null
			}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.status, "failed"))).run();
			db.update(productions).set({
				state: "PENDING",
				paused: false,
				error: null,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, id)).run();
			log(id, "info", "Reexecução solicitada.");
			if (p.currentStep === "assets") scheduleAssets(id);
			else if (p.currentStep === "audio") scheduleAudio(id);
			else if (p.approvedAt && p.script) schedulePlanning(id);
			else schedule(id);
			return {
				accepted: true,
				productionId: id
			};
		},
		async buildTimeline(id) {
			const production = snapshot(id);
			if (!production.scenePlan?.scenes.length || !production.visualPlan?.scenes.length) throw new Error("A produção precisa ter roteiro de cenas e plano visual concluídos.");
			const mold = db.select().from(molds).where((0, eq)(molds.id, production.moldId)).get();
			if (!mold) throw new Error("Molde de edição não encontrado.");
			const profile = mold.profile;
			const audioRows = db.select({
				sceneIndex: sceneAssets.sceneIndex,
				assetId: assets.id,
				path: assets.path,
				kind: assets.kind
			}).from(sceneAssets).innerJoin(assets, (0, eq)(sceneAssets.assetId, assets.id)).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.role, "narration"))).all();
			const visualRows = db.select({
				sceneAssetId: sceneAssets.id,
				sceneIndex: sceneAssets.sceneIndex,
				assetId: assets.id,
				path: assets.path,
				kind: assets.kind,
				durationSec: assets.durationSec
			}).from(sceneAssets).innerJoin(assets, (0, eq)(sceneAssets.assetId, assets.id)).where((0, and)((0, eq)(sceneAssets.productionId, id), (0, eq)(sceneAssets.role, "visual"))).all().sort((a, b) => a.sceneAssetId - b.sceneAssetId);
			const timelineScenes = [];
			let cursor = 0;
			for (const scene of production.scenePlan.scenes) {
				const audio = audioRows.find((row) => row.sceneIndex === scene.index);
				const sceneVisuals = visualRows.filter((row) => row.sceneIndex === scene.index);
				if (!audio || audio.kind !== "narration") throw new Error(`A narração da cena ${scene.index + 1} não está vinculada. Gere novamente o áudio antes da timeline.`);
				if (!sceneVisuals.length || sceneVisuals.some((item) => !["image", "video"].includes(item.kind))) throw new Error(`A mídia visual da cena ${scene.index + 1} não está selecionada.`);
				const audioDuration = await probeDuration(audio.path);
				const sourceDurations = await Promise.all(sceneVisuals.map((item) => item.kind === "video" ? probeDuration(item.path) : Promise.resolve(null)));
				const visualPlan = production.visualPlan.scenes.find((item) => item.index === scene.index);
				if (!visualPlan) throw new Error(`Direção visual ausente para a cena ${scene.index + 1}.`);
				const transitionType = profile.transitions.allowed.includes(visualPlan.transitionIn) ? visualPlan.transitionIn : profile.transitions.primary;
				const transitionDuration = transitionType === "cut" ? 0 : Math.min(profile.transitions.durationSec, audioDuration / 2, 2);
				const motionSequence = [
					visualPlan.motion === "none" ? profile.camera.defaultMotion : visualPlan.motion,
					"pan_left",
					"zoom_out",
					"pan_right",
					"zoom_in"
				];
				const captionWords = buildCaptionWords(scene.narration, cursor, audioDuration, profile.captions.enabled);
				timelineScenes.push({
					index: scene.index,
					startSec: Number(cursor.toFixed(3)),
					durationSec: Number(audioDuration.toFixed(3)),
					narrationText: scene.narration,
					audioPath: audio.path,
					visuals: sceneVisuals.map((visualAsset, index) => {
						const start = cursor + audioDuration * index / sceneVisuals.length;
						const duration = cursor + audioDuration * (index + 1) / sceneVisuals.length - start;
						const sourceDuration = sourceDurations[index];
						return {
							assetId: visualAsset.assetId,
							kind: visualAsset.kind,
							path: visualAsset.path,
							startSec: Number(start.toFixed(3)),
							durationSec: Number(duration.toFixed(3)),
							sourceDurationSec: sourceDuration === null ? null : Number(sourceDuration.toFixed(3)),
							loop: sourceDuration !== null && sourceDuration < duration,
							motion: motionSequence[index % motionSequence.length],
							motionIntensity: profile.camera.useKenBurns ? Math.max(profile.camera.zoomIntensity, .035) : 0
						};
					}),
					captionWords,
					transitionIn: {
						type: transitionType,
						durationSec: Number(transitionDuration.toFixed(3))
					},
					sfx: []
				});
				cursor += audioDuration;
			}
			const [width, height] = mold.resolution === "1080x1920" ? [1080, 1920] : [1920, 1080];
			const captionProfile = {
				...profile.captions,
				fontSize: Math.max(30, Math.min(44, profile.captions.fontSize)),
				wordsPerLine: Math.max(3, Math.min(4, profile.captions.wordsPerLine)),
				uppercase: false,
				animation: profile.captions.animation === "pop" ? "fade" : profile.captions.animation
			};
			const candidate = {
				fps: mold.fps,
				width,
				height,
				durationSec: Number(cursor.toFixed(3)),
				scenes: timelineScenes,
				captions: captionProfile,
				colorGrade: profile.visuals.colorGrade,
				music: {
					path: null,
					volume: profile.audio.musicVolume,
					duckingDb: profile.audio.duckingDb
				}
			};
			const parsed = TimelineSchema.safeParse(candidate);
			if (!parsed.success) throw new Error("A timeline calculada não passou na validação: " + parsed.error.issues.slice(0, 5).map((issue) => issue.path.join(".") + " " + issue.message).join("; "));
			db.update(productions).set({
				timeline: parsed.data,
				state: "EDITING",
				currentStep: "timeline",
				progress: 97,
				error: null,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, id)).run();
			db.update(productionSteps).set({
				status: "done",
				output: {
					durationSec: parsed.data.durationSec,
					sceneCount: parsed.data.scenes.length,
					fps: parsed.data.fps,
					width: parsed.data.width,
					height: parsed.data.height,
					captionWordCount: parsed.data.scenes.reduce((sum, item) => sum + item.captionWords.length, 0)
				},
				finishedAt: /* @__PURE__ */ new Date(),
				error: null
			}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "timeline"))).run();
			log(id, "info", `Timeline criada: ${parsed.data.scenes.length} cenas, ${parsed.data.durationSec.toFixed(1)} segundos, ${parsed.data.fps} FPS.`, "timeline");
			return snapshot(id);
		},
		adjustVisualDuration(input) {
			const current = db.select().from(productions).where((0, eq)(productions.id, input.productionId)).get();
			if (!current?.timeline) throw new Error("Construa a timeline antes de ajustar a duração dos visuais.");
			const timeline = structuredClone(current.timeline);
			const scene = timeline.scenes.find((item) => item.index === input.sceneIndex);
			if (!scene) throw new Error("Cena não encontrada na timeline.");
			if (scene.visuals.length < 2) throw new Error("Uma cena com apenas um visual ocupa toda a duração da narração.");
			const selected = scene.visuals[input.visualIndex];
			if (!selected) throw new Error("Visual não encontrado nesta posição.");
			const minDuration = .5;
			const otherVisuals = scene.visuals.filter((_, index) => index !== input.visualIndex);
			const maxDuration = scene.durationSec - minDuration * otherVisuals.length;
			const nextDuration = Math.max(minDuration, Math.min(maxDuration, Number((selected.durationSec + input.deltaSec).toFixed(3))));
			const oldOthers = otherVisuals.reduce((sum, item) => sum + item.durationSec, 0);
			const remaining = scene.durationSec - nextDuration;
			selected.durationSec = Number(nextDuration.toFixed(3));
			let allocated = 0;
			otherVisuals.forEach((item, index) => {
				const value = index === otherVisuals.length - 1 ? remaining - allocated : remaining * (oldOthers > 0 ? item.durationSec / oldOthers : 1 / otherVisuals.length);
				item.durationSec = Number(value.toFixed(3));
				allocated += item.durationSec;
			});
			const roundingDelta = Number((scene.durationSec - scene.visuals.reduce((sum, item) => sum + item.durationSec, 0)).toFixed(3));
			if (Math.abs(roundingDelta) > 0) otherVisuals[otherVisuals.length - 1].durationSec = Number((otherVisuals[otherVisuals.length - 1].durationSec + roundingDelta).toFixed(3));
			let visualCursor = scene.startSec;
			scene.visuals.forEach((item) => {
				item.startSec = Number(visualCursor.toFixed(3));
				visualCursor += item.durationSec;
			});
			const parsed = TimelineSchema.safeParse(timeline);
			if (!parsed.success) throw new Error("A timeline ajustada não passou na validação: " + parsed.error.issues.slice(0, 3).map((issue) => issue.message).join("; "));
			db.update(productions).set({
				timeline: parsed.data,
				state: "EDITING",
				currentStep: "timeline",
				videoPath: null,
				previewPath: null,
				qaReport: null,
				error: null,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, input.productionId)).run();
			db.update(productionSteps).set({
				status: "pending",
				output: null,
				finishedAt: null,
				error: null
			}).where((0, and)((0, eq)(productionSteps.productionId, input.productionId), (0, eq)(productionSteps.step, "render"))).run();
			db.update(productionSteps).set({
				status: "pending",
				output: null,
				finishedAt: null,
				error: null
			}).where((0, and)((0, eq)(productionSteps.productionId, input.productionId), (0, eq)(productionSteps.step, "quality"))).run();
			log(input.productionId, "info", `Duração do visual ${input.visualIndex + 1} da cena ${input.sceneIndex + 1} ajustada para ${selected.durationSec.toFixed(1)}s; restante redistribuído automaticamente.`, "timeline");
			return snapshot(input.productionId);
		},
		assignVisualAsset(input) {
			if (!snapshot(input.productionId).scenePlan?.scenes.some((scene) => scene.index === input.sceneIndex)) throw new Error("Cena não encontrada nesta produção.");
			const asset = db.select().from(assets).where((0, eq)(assets.id, input.assetId)).get();
			if (!asset || !["image", "video"].includes(asset.kind)) throw new Error("Selecione uma imagem ou vídeo válido da Biblioteca.");
			const existing = db.select().from(sceneAssets).where((0, and)((0, eq)(sceneAssets.productionId, input.productionId), (0, eq)(sceneAssets.sceneIndex, input.sceneIndex), (0, eq)(sceneAssets.role, "visual"))).all();
			if (input.mode === "append" && existing.some((row) => row.assetId === input.assetId)) throw new Error("Este recurso já está adicionado à cena.");
			if (input.mode === "append" && existing.length >= 12) throw new Error("Cada cena aceita no máximo 12 visuais.");
			db.transaction(() => {
				if (input.mode !== "append") db.delete(sceneAssets).where((0, and)((0, eq)(sceneAssets.productionId, input.productionId), (0, eq)(sceneAssets.sceneIndex, input.sceneIndex), (0, eq)(sceneAssets.role, "visual"))).run();
				db.insert(sceneAssets).values({
					productionId: input.productionId,
					sceneIndex: input.sceneIndex,
					assetId: input.assetId,
					role: "visual",
					query: input.query?.slice(0, 100) ?? "Seleção manual",
					manual: true
				}).run();
			});
			db.update(productions).set({
				timeline: null,
				state: "READY_FOR_ASSETS",
				currentStep: "assets",
				progress: 95,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, input.productionId)).run();
			db.update(productionSteps).set({
				status: "pending",
				output: null,
				finishedAt: null,
				error: null
			}).where((0, and)((0, eq)(productionSteps.productionId, input.productionId), (0, eq)(productionSteps.step, "timeline"))).run();
			log(input.productionId, "info", `Visual ${input.mode === "append" ? "adicionado à sequência" : "definido/substituído"} da cena ${input.sceneIndex + 1}. Timeline anterior invalidada.`, "assets");
			return snapshot(input.productionId);
		},
		removeVisualAsset(input) {
			if (!snapshot(input.productionId).scenePlan?.scenes.some((scene) => scene.index === input.sceneIndex)) throw new Error("Cena não encontrada nesta produção.");
			const rows = db.select().from(sceneAssets).where((0, and)((0, eq)(sceneAssets.productionId, input.productionId), (0, eq)(sceneAssets.sceneIndex, input.sceneIndex), (0, eq)(sceneAssets.role, "visual"))).all();
			const target = rows.find((row) => row.assetId === input.assetId);
			if (!target) throw new Error("Visual não encontrado nesta cena.");
			if (rows.length <= 1) throw new Error("Cada cena precisa manter pelo menos um visual.");
			db.delete(sceneAssets).where((0, eq)(sceneAssets.id, target.id)).run();
			db.update(productions).set({
				timeline: null,
				state: "READY_FOR_ASSETS",
				currentStep: "assets",
				progress: 95,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, input.productionId)).run();
			db.update(productionSteps).set({
				status: "pending",
				output: null,
				finishedAt: null,
				error: null
			}).where((0, and)((0, eq)(productionSteps.productionId, input.productionId), (0, eq)(productionSteps.step, "timeline"))).run();
			log(input.productionId, "info", `Visual removido da cena ${input.sceneIndex + 1}. Timeline invalidada.`, "assets");
			return snapshot(input.productionId);
		},
		moveVisualAsset(input) {
			if (!snapshot(input.productionId).scenePlan?.scenes.some((scene) => scene.index === input.sceneIndex)) throw new Error("Cena não encontrada nesta produção.");
			const rows = db.select().from(sceneAssets).where((0, and)((0, eq)(sceneAssets.productionId, input.productionId), (0, eq)(sceneAssets.sceneIndex, input.sceneIndex), (0, eq)(sceneAssets.role, "visual"))).all().sort((a, b) => a.id - b.id);
			const index = rows.findIndex((row) => row.assetId === input.assetId);
			if (index < 0) throw new Error("Visual não encontrado nesta cena.");
			const targetIndex = index + (input.direction === "up" ? -1 : 1);
			if (targetIndex < 0 || targetIndex >= rows.length) return snapshot(input.productionId);
			const current = rows[index], target = rows[targetIndex];
			db.transaction(() => {
				db.update(sceneAssets).set({ id: -target.id }).where((0, eq)(sceneAssets.id, current.id)).run();
				db.update(sceneAssets).set({ id: current.id }).where((0, eq)(sceneAssets.id, target.id)).run();
				db.update(sceneAssets).set({ id: target.id }).where((0, eq)(sceneAssets.id, -target.id)).run();
			});
			db.update(productions).set({
				timeline: null,
				state: "READY_FOR_ASSETS",
				currentStep: "assets",
				progress: 95,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, input.productionId)).run();
			db.update(productionSteps).set({
				status: "pending",
				output: null,
				finishedAt: null,
				error: null
			}).where((0, and)((0, eq)(productionSteps.productionId, input.productionId), (0, eq)(productionSteps.step, "timeline"))).run();
			log(input.productionId, "info", `Ordem dos visuais atualizada na cena ${input.sceneIndex + 1}. Timeline invalidada.`, "assets");
			return snapshot(input.productionId);
		},
		async generateSeoPackage(id) {
			try {
				const production = snapshot(id);
				if (!production.script) throw new Error("Gere o roteiro antes de criar título, descrição e thumbnail.");
				const researchOutput = db.select().from(productionSteps).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "research"))).get()?.output;
				const provider = researchOutput?.provider ?? "anthropic";
								const keys = await getCredentials();
				const controller = new AbortController();
				db.update(productionSteps).set({
					status: "running",
					startedAt: /* @__PURE__ */ new Date(),
					finishedAt: null,
					error: null
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "seo"))).run();
				log(id, "info", "Gerando metadados SEO e três direções de thumbnail.", "seo");
				const result = await generateStructured(provider, keys, "Você é especialista em estratégia editorial e SEO para YouTube. Gere metadados claros, relevantes e honestos, sem clickbait enganoso, keyword stuffing ou promessas que o vídeo não cumpre. Use o idioma solicitado. Crie exatamente 3 conceitos realmente diferentes de thumbnail, com frases curtas, contraste forte e composição visual específica. Responda somente JSON válido com {seo:{title,description,tags,keywords,hashtags,categoryId,language,suggestions},thumbnail:{concepts:[{headline,imagePrompt,composition,textPosition,colors}]}}. title máximo 100 caracteres; tags até 30; keywords até 20; hashtags até 5; cada headline entre 2 e 40 caracteres.", JSON.stringify({
					tema: production.topic,
					canal: production.channelName,
					nicho: db.select().from(channels).where((0, eq)(channels.id, production.channelId)).get()?.niche ?? "",
					idioma: production.language,
					roteiro: production.script,
					objetivo: "Melhorar descoberta e taxa de clique sem distorcer o conteúdo."
				}), controller.signal);
				const payload = result.value;
				const rawSeo = payload?.seo && typeof payload.seo === 'object' ? payload.seo : {};
				const toList = (value, max) => { const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;\\n]/) : []; return list.filter(item => typeof item === 'string' && item.trim().length > 0).map(item => item.trim().slice(0, max)).slice(0, 20); };
				const normalizedSeo = { ...rawSeo, tags: toList(rawSeo.tags, 100).slice(0, 30), keywords: toList(rawSeo.keywords, 20), hashtags: toList(rawSeo.hashtags, 50).slice(0, 5), suggestions: toList(rawSeo.suggestions, 300) };
				const seo = SeoSchema.safeParse(normalizedSeo);
				if (!seo.success) throw new Error("Metadados SEO inválidos: " + seo.error.issues.slice(0, 5).map((i) => i.path.join(".") + " " + i.message).join("; "));
				const parsedThumbnail = ThumbnailConceptSchema.safeParse(payload?.thumbnail);
				const shortTopic = (production.script.title || production.topic).trim().slice(0, 28);
				const fallbackConcepts = [
					{
						headline: "O LADO OCULTO",
						imagePrompt: `Imagem cinematográfica e realista relacionada a ${production.topic}, atmosfera de mistério.`,
						composition: "Elemento principal grande no lado direito, fundo escuro e espaço limpo à esquerda para texto.",
						textPosition: "left",
						colors: ["dourado", "preto"]
					},
					{
						headline: "A VERDADE SOBRE " + shortTopic.slice(0, 20),
						imagePrompt: `Cena de impacto visual que represente ${production.topic}, iluminação dramática e alto contraste.`,
						composition: "Close cinematográfico do elemento central, texto curto no topo direito.",
						textPosition: "right",
						colors: ["vermelho", "preto"]
					},
					{
						headline: "NINGUÉM EXPLICA ISSO",
						imagePrompt: `Composição editorial intrigante sobre ${production.topic}, detalhe visual marcante e fundo desfocado.`,
						composition: "Composição dividida entre detalhe e contexto, texto grande na faixa inferior.",
						textPosition: "bottom",
						colors: ["branco", "azul"]
					}
				];
				const thumbnail = parsedThumbnail.success ? parsedThumbnail.data : ThumbnailConceptSchema.parse({ concepts: fallbackConcepts });
				if (!parsedThumbnail.success) log(id, "warn", "A IA retornou conceitos de thumbnail fora do formato esperado. O CZAR criou três conceitos alternativos para não interromper a produção.", "thumbnail");
				const version = db.select({ version: thumbnails.version }).from(thumbnails).where((0, eq)(thumbnails.productionId, id)).all().reduce((max, row) => Math.max(max, row.version), 0) + 1;
				db.transaction(() => {
					db.update(productions).set({
						seo:seo.data,
						updatedAt: /* @__PURE__ */ new Date()
					}).where((0, eq)(productions.id, id)).run();
					for (const concept of thumbnail.concepts) db.insert(thumbnails).values({
						productionId: id,
						version,
						concept,
						headline: concept.headline,
						selected: false
					}).run();
					db.update(productionSteps).set({
						status: "pending",
						output: null,
						finishedAt: null,
						error: null
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "thumbnail"))).run();
					db.update(productionSteps).set({
						status: "done",
						output: {
							version,
							conceptCount: thumbnail.concepts.length,
							model: result.model,
							inputTokens: result.inputTokens,
							outputTokens: result.outputTokens,
							thumbnailFallback: !parsedThumbnail.success
						},
						finishedAt: /* @__PURE__ */ new Date(),
						error: null
					}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "seo"))).run();
					db.insert(apiUsage).values({
						provider,
						model: result.model,
						operation: "seo-thumbnail-package",
						inputTokens: result.inputTokens,
						outputTokens: result.outputTokens,
						productionId: id
					}).run();
					log(id, "info", `Pacote SEO gerado: título, descrição, ${seo.data.tags.length} tags e ${thumbnail.concepts.length} conceitos de thumbnail.`, "seo");
				});
				return snapshot(id);
			} catch (error) {
				const message = error instanceof Error ? error.message : "Falha desconhecida ao gerar o pacote SEO e os conceitos de thumbnail.";
				db.update(productionSteps).set({
					status: "failed",
					error: message,
					finishedAt: /* @__PURE__ */ new Date()
				}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "seo"))).run();
				log(id, "error", message, "seo");
				throw error;
			}
		},
		approveScript(id) {
			const p = snapshot(id);
			if (p.state !== "READY_FOR_REVIEW" || !p.script) throw new Error("Gere e revise o roteiro antes de aprovar.");
			db.update(productions).set({
				state: "APPROVED",
				approvedAt: /* @__PURE__ */ new Date(),
				progress: 40,
				updatedAt: /* @__PURE__ */ new Date()
			}).where((0, eq)(productions.id, id)).run();
			db.update(productionSteps).set({
				status: "done",
				output: {
					approved: true,
					approvedAt: (/* @__PURE__ */ new Date()).toISOString()
				}
			}).where((0, and)((0, eq)(productionSteps.productionId, id), (0, eq)(productionSteps.step, "script"))).run();
			log(id, "info", "Roteiro aprovado. Iniciando divisão em cenas e direção visual.", "script");
			schedulePlanning(id);
			return snapshot(id);
		}
	};
}
// apps/desktop/electron/main/services/video-render.ts

export { createProductionService }
