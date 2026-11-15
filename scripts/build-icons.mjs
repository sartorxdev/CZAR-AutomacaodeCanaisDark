import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const source = 'resources/assets/czar-logo.png'
const output = 'build'
const iconset = join(output, 'icon.iconset')
await mkdir(iconset, { recursive: true })

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.status !== 0) throw new Error(command + ' failed: ' + (result.status ?? result.error))
}

const macSizes = [
  ['icon_16x16.png', 16], ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32], ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128], ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256], ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512], ['icon_512x512@2x.png', 1024]
]
for (const [name, size] of macSizes) {
  run('sips', ['-s', 'format', 'png', '-z', String(size), String(size), source, '--out', join(iconset, name)])
}
run('iconutil', ['-c', 'icns', iconset, '-o', join(output, 'icon.icns')])

const icoPng = join(output, 'icon-256.png')
run('sips', ['-s', 'format', 'png', '-z', '256', '256', source, '--out', icoPng])
const png = await readFile(icoPng)
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(1, 4)
const entry = Buffer.alloc(16)
entry.writeUInt8(0, 0)
entry.writeUInt8(0, 1)
entry.writeUInt8(0, 2)
entry.writeUInt8(0, 3)
entry.writeUInt16LE(1, 4)
entry.writeUInt16LE(32, 6)
entry.writeUInt32LE(png.length, 8)
entry.writeUInt32LE(22, 12)
await writeFile(join(output, 'icon.ico'), Buffer.concat([header, entry, png]))
console.log('Ícones macOS (.icns) e Windows (.ico) gerados.')
