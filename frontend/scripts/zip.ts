import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'

const DATE = (1 << 5) | 1 // 1 January 1980, so the same files always give the same zip
const UTF8_NAMES = 1 << 11

/**
 * A folder as a .zip, every file under `root/`. Written here because the build machine may have
 * no `zip` command. The format: each file with a header, then a list of all of them.
 */
export function zipFolder(folder: string, root: string): Buffer {
  const files: Buffer[] = []
  const list: Buffer[] = []
  let offset = 0
  const paths = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
  for (const path of paths) {
    const data = readFileSync(path)
    const packed = deflateRawSync(data)
    const name = Buffer.from(join(root, path.slice(folder.length)).replaceAll('\\', '/'))
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0) // version needed
    about.writeUInt16LE(UTF8_NAMES, 2)
    about.writeUInt16LE(8, 4) // deflate
    about.writeUInt16LE(DATE, 8)
    about.writeUInt32LE(crc32(data), 10)
    about.writeUInt32LE(packed.length, 14)
    about.writeUInt32LE(data.length, 18)
    about.writeUInt16LE(name.length, 22)
    const file = Buffer.concat([Buffer.from('PK\x03\x04'), about, name, packed])
    const place = Buffer.alloc(14)
    place.writeUInt32LE(offset, 10)
    list.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00'), about, place, name]))
    files.push(file)
    offset += file.length
  }
  const contents = Buffer.concat(list)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(paths.length, 4)
  end.writeUInt16LE(paths.length, 6)
  end.writeUInt32LE(contents.length, 8)
  end.writeUInt32LE(offset, 12)
  return Buffer.concat([...files, contents, Buffer.from('PK\x05\x06'), end])
}
