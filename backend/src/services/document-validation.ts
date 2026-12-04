import { inflateRawSync } from 'node:zlib';

export type SupportedDocumentMime =
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'text/plain'
  | 'text/markdown'
  | 'text/csv';

export type DocumentValidationErrorCode =
  | 'FILE_TOO_LARGE'
  | 'INVALID_FILE'
  | 'UNSUPPORTED_FORMAT'
  | 'MIME_MISMATCH'
  | 'UNSAFE_ARCHIVE'
  | 'UNSAFE_FILENAME';

export type DocumentUploadValidation =
  | { valid: true; safeFilename: string; mimeType: SupportedDocumentMime; extension: string }
  | { valid: false; error: { code: DocumentValidationErrorCode; message: string } };

export const MAX_DOCUMENT_SIZE = 50 * 1024 * 1024;
export const MAX_DOCX_EXPANDED_SIZE = 50 * 1024 * 1024;
const MAX_DOCX_ENTRIES = 2_000;
const MIME_BY_EXTENSION: Record<string, SupportedDocumentMime> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
};

function invalid(code: DocumentValidationErrorCode, message: string): DocumentUploadValidation {
  return { valid: false, error: { code, message } };
}

function sanitizeFilename(originalName: string): string | null {
  const basename = originalName.replace(/\\/g, '/').split('/').at(-1) ?? '';
  const cleaned = basename
    // eslint-disable-next-line no-control-regex -- strip control bytes from untrusted filenames
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^\p{L}\p{N}._ -]/gu, '_')
    .trim()
    .replace(/^\.+$/, '');
  return cleaned && cleaned.length <= 180 ? cleaned : null;
}

function isValidUtf8Text(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    let suspiciousControls = 0;
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;
      if (
        (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0c && code !== 0x0d) ||
        code === 0x7f
      ) {
        suspiciousControls += 1;
      }
    }
    return text.length === 0 || suspiciousControls / text.length <= 0.01;
  } catch {
    return false;
  }
}

function isValidDocxArchive(buffer: Buffer): boolean {
  const minEocd = Math.max(0, buffer.length - 22 - 0xffff);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= minEocd; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) return false;

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const centralDirectoryDisk = buffer.readUInt16LE(eocdOffset + 6);
  const diskEntries = buffer.readUInt16LE(eocdOffset + 8);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const directorySize = buffer.readUInt32LE(eocdOffset + 12);
  const directoryOffset = buffer.readUInt32LE(eocdOffset + 16);
  const commentLength = buffer.readUInt16LE(eocdOffset + 20);
  if (
    diskNumber !== 0 ||
    centralDirectoryDisk !== 0 ||
    diskEntries !== totalEntries ||
    totalEntries === 0 ||
    totalEntries > MAX_DOCX_ENTRIES ||
    totalEntries === 0xffff ||
    directoryOffset === 0xffffffff ||
    directorySize === 0xffffffff ||
    eocdOffset + 22 + commentLength > buffer.length ||
    directoryOffset + directorySize > eocdOffset
  )
    return false;

  let offset = directoryOffset;
  let expandedBytes = 0;
  const names = new Set<string>();
  const localOffsets = new Set<number>();
  const localRanges: Array<{ start: number; end: number }> = [];
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > directoryOffset + directorySize || buffer.readUInt32LE(offset) !== 0x02014b50)
      return false;
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const entryCommentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const nextOffset = offset + 46 + nameLength + extraLength + entryCommentLength;
    if (
      nextOffset > directoryOffset + directorySize ||
      localHeaderOffset + 30 > directoryOffset ||
      localOffsets.has(localHeaderOffset)
    )
      return false;
    if ((flags & 0x0001) !== 0 || ![0, 8].includes(method)) return false;
    if (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff) return false;
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    if (
      !name ||
      name.startsWith('/') ||
      name.includes('\\') ||
      name.split('/').includes('..') ||
      names.has(name)
    )
      return false;
    names.add(name);

    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) return false;
    const localFlags = buffer.readUInt16LE(localHeaderOffset + 6);
    const localMethod = buffer.readUInt16LE(localHeaderOffset + 8);
    const localCrc = buffer.readUInt32LE(localHeaderOffset + 14);
    const localCompressedSize = buffer.readUInt32LE(localHeaderOffset + 18);
    const localUncompressedSize = buffer.readUInt32LE(localHeaderOffset + 22);
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const localNameStart = localHeaderOffset + 30;
    const localDataStart = localNameStart + localNameLength + localExtraLength;
    const localNameEnd = localNameStart + localNameLength;
    const localDataEnd = localDataStart + compressedSize;
    if (
      localFlags !== flags ||
      localMethod !== method ||
      localNameLength !== nameLength ||
      localNameEnd > directoryOffset ||
      localDataStart > directoryOffset ||
      localDataEnd > directoryOffset ||
      buffer.toString('utf8', localNameStart, localNameEnd) !== name ||
      localCompressedSize === 0xffffffff ||
      localUncompressedSize === 0xffffffff
    )
      return false;

    if (uncompressedSize > MAX_DOCX_EXPANDED_SIZE - expandedBytes) return false;
    let actualUncompressedSize: number;
    try {
      const compressedData = buffer.subarray(localDataStart, localDataEnd);
      actualUncompressedSize =
        method === 0
          ? compressedData.length
          : inflateRawSync(compressedData, {
              maxOutputLength: MAX_DOCX_EXPANDED_SIZE - expandedBytes + 1,
            }).length;
    } catch {
      return false;
    }
    if (actualUncompressedSize !== uncompressedSize) return false;

    const hasDataDescriptor = (flags & 0x0008) !== 0;
    if (hasDataDescriptor) {
      if (
        (localCrc !== 0 && localCrc !== crc) ||
        (localCompressedSize !== 0 && localCompressedSize !== compressedSize) ||
        (localUncompressedSize !== 0 && localUncompressedSize !== uncompressedSize)
      )
        return false;

      const descriptorOffsets =
        localDataEnd + 4 <= directoryOffset && buffer.readUInt32LE(localDataEnd) === 0x08074b50
          ? [localDataEnd + 4, localDataEnd]
          : [localDataEnd];
      const matchingDescriptorOffset = descriptorOffsets.find(
        (descriptorOffset) =>
          descriptorOffset + 12 <= directoryOffset &&
          buffer.readUInt32LE(descriptorOffset) === crc &&
          buffer.readUInt32LE(descriptorOffset + 4) === compressedSize &&
          buffer.readUInt32LE(descriptorOffset + 8) === uncompressedSize,
      );
      if (matchingDescriptorOffset === undefined) return false;
      const descriptorLength = matchingDescriptorOffset - localDataEnd + 12;
      localRanges.push({ start: localHeaderOffset, end: localDataEnd + descriptorLength });
    } else {
      if (
        localCrc !== crc ||
        localCompressedSize !== compressedSize ||
        localUncompressedSize !== uncompressedSize
      )
        return false;
      localRanges.push({ start: localHeaderOffset, end: localDataEnd });
    }
    localOffsets.add(localHeaderOffset);

    expandedBytes += actualUncompressedSize;
    if (
      uncompressedSize > 1024 * 1024 &&
      (compressedSize === 0 || uncompressedSize / compressedSize > 1_000)
    )
      return false;
    if (/^(word\/vbaProject\.bin|word\/activeX\/|word\/embeddings\/)/i.test(name)) return false;
    offset = nextOffset;
  }

  localRanges.sort((left, right) => left.start - right.start);
  for (let index = 1; index < localRanges.length; index += 1) {
    if (localRanges[index]!.start < localRanges[index - 1]!.end) return false;
  }

  return (
    offset === directoryOffset + directorySize &&
    names.has('[Content_Types].xml') &&
    names.has('word/document.xml')
  );
}

/** Check bytes and archive metadata before any format parser receives untrusted data. */
export function validateDocumentUpload(
  buffer: Buffer,
  originalName: string,
  claimedMimeType: string,
): DocumentUploadValidation {
  if (buffer.length === 0) return invalid('INVALID_FILE', 'The uploaded file is empty.');
  if (buffer.length > MAX_DOCUMENT_SIZE)
    return invalid('FILE_TOO_LARGE', 'The uploaded file exceeds the 50 MB limit.');

  const safeFilename = sanitizeFilename(originalName);
  if (!safeFilename) return invalid('UNSAFE_FILENAME', 'The uploaded filename is invalid.');
  const extension = safeFilename.slice(safeFilename.lastIndexOf('.')).toLowerCase();
  const looksLikePdf = /^%PDF-\d\.\d/.test(
    buffer.toString('latin1', 0, Math.min(buffer.length, 16)),
  );
  const looksLikeZip = buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50;
  if ((looksLikePdf && extension !== '.pdf') || (looksLikeZip && extension !== '.docx')) {
    return invalid(
      'MIME_MISMATCH',
      'The file content signature does not match the filename format.',
    );
  }
  const expectedMimeType = MIME_BY_EXTENSION[extension];
  if (!expectedMimeType)
    return invalid(
      'UNSUPPORTED_FORMAT',
      'Supported formats are PDF, TXT, Markdown, CSV, and DOCX.',
    );
  if (claimedMimeType !== expectedMimeType)
    return invalid('MIME_MISMATCH', 'The claimed file type does not match the filename format.');

  if (extension === '.pdf' && !looksLikePdf) {
    return invalid('INVALID_FILE', 'The file does not contain a valid PDF signature.');
  }
  if (extension === '.docx' && !isValidDocxArchive(buffer)) {
    return invalid(
      'UNSAFE_ARCHIVE',
      'The DOCX archive is malformed, encrypted, too large, or contains unsupported active content.',
    );
  }
  if (['.txt', '.md', '.csv'].includes(extension) && !isValidUtf8Text(buffer)) {
    return invalid('INVALID_FILE', 'The file is not valid UTF-8 text.');
  }

  return { valid: true, safeFilename, mimeType: expectedMimeType, extension };
}
