// Content-based MIME detection from the leading bytes of a file.
//
// The MIME type carried in a multipart part is supplied by the client and can
// be set to anything, so an executable can be uploaded claiming to be an image.
// The signatures below are the magic numbers published by the relevant
// format/vendor specs; only types whose content can actually be told apart
// from their first bytes are recognised.

function startsWith (buffer, bytes) {
  if (buffer.length < bytes.length) return false

  for (var i = 0; i < bytes.length; i++) {
    if (buffer[i] !== bytes[i]) return false
  }

  return true
}

function isAsciiText (buffer) {
  // A shebang script is plain ASCII text whose first two bytes are "#!".
  return startsWith(buffer, [0x23, 0x21])
}

// Returns the MIME type implied by the file's content, or null when no
// signature matches. Only the first few hundred bytes are needed, but the
// caller may pass the whole file; extra bytes are ignored.
function detectMimeType (buffer) {
  if (!buffer || buffer.length === 0) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(buffer, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) {
    return 'image/png'
  }

  // JPEG: FF D8 FF
  if (startsWith(buffer, [0xFF, 0xD8, 0xFF])) return 'image/jpeg'

  // GIF: "GIF87a" or "GIF89a"
  if (startsWith(buffer, Buffer.from('GIF87a')) ||
      startsWith(buffer, Buffer.from('GIF89a'))) {
    return 'image/gif'
  }

  // WebP/RIFF: "RIFF" .... "WEBP"
  if (buffer.length >= 12 &&
      startsWith(buffer, Buffer.from('RIFF')) &&
      buffer[8] === 0x57 && buffer[9] === 0x45 &&
      buffer[10] === 0x42 && buffer[11] === 0x50) {
    return 'image/webp'
  }

  // PDF: "%PDF-"
  if (startsWith(buffer, Buffer.from('%PDF-'))) return 'application/pdf'

  // ZIP and Office Open XML (.docx, .xlsx, ...): "PK" 03 04
  if (startsWith(buffer, [0x50, 0x4B, 0x03, 0x04])) {
    return 'application/zip'
  }

  // RAR: "Rar!" 1A 07
  if (startsWith(buffer, [0x52, 0x61, 0x72, 0x21, 0x1A, 0x07])) {
    return 'application/vnd.rar'
  }

  // gzip: 1F 8B
  if (startsWith(buffer, [0x1F, 0x8B])) return 'application/gzip'

  // ELF executable: 7F "ELF"
  if (startsWith(buffer, [0x7F, 0x45, 0x4C, 0x46])) {
    return 'application/x-executable'
  }

  // Windows PE: "MZ"
  if (startsWith(buffer, [0x4D, 0x5A])) {
    return 'application/x-dosexec'
  }

  // Mach-O fat / single-architecture binaries. CA FE BA BE is shared with the
  // Java class magic; treat it as a Mach-O fat binary here, since a class file
  // is still covered by the executable list either way when spoofing an image.
  if (startsWith(buffer, [0xCA, 0xFE, 0xBA, 0xBE]) ||
      startsWith(buffer, [0xCF, 0xFA, 0xED, 0xFE]) ||
      startsWith(buffer, [0xFE, 0xED, 0xFA, 0xCF]) ||
      startsWith(buffer, [0xFE, 0xED, 0xFA, 0xCE]) ||
      startsWith(buffer, [0xCE, 0xFA, 0xED, 0xFE])) {
    return 'application/x-mach-binary'
  }

  // Scripts with a shebang line
  if (isAsciiText(buffer)) return 'text/x-shellscript'

  return null
}

// Types whose bytes identify an executable or otherwise runnable payload.
// Anything detected as one of these must never pass a declared image/document
// type check, regardless of the client-supplied MIME.
var EXECUTABLE_TYPES = [
  'application/x-executable',
  'application/x-dosexec',
  'application/java-vm',
  'application/x-mach-binary',
  'text/x-shellscript'
]

function isExecutableType (mimeType) {
  return EXECUTABLE_TYPES.indexOf(mimeType) !== -1
}

// Decide whether a file whose bytes were detected as `actualMime` is allowed
// to carry the client-declared `declaredMime`. The rule is deliberately
// strict: an unrecognised or empty body cannot back a specific declared type
// (there are no bytes proving the claim), and an executable body never matches
// anything but itself.
function mimeTypeMatches (declaredMime, actualMime) {
  if (!declaredMime || !actualMime) return false
  if (isExecutableType(actualMime)) return actualMime === declaredMime

  return actualMime === declaredMime
}

module.exports = {
  detectMimeType: detectMimeType,
  mimeTypeMatches: mimeTypeMatches
}
