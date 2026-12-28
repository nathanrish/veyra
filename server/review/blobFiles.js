// @ts-check
import { BlobNotFoundError, del, head, issueSignedToken, presignUrl } from '@vercel/blob';

const HOUR = 60 * 60_000;

/** Files in Vercel Blob's private storage. Browsers and Blender talk to it directly, so nothing large passes through a function. @type {import('./review.js').Files} */
export const blobFiles = {
  async place(pathname, type, size) {
    const limits = { allowedContentTypes: [type], maximumSizeInBytes: size, validUntil: Date.now() + HOUR };
    const token = await issueSignedToken({ pathname, operations: ['put'], ...limits });
    const { presignedUrl } = await presignUrl(token, { operation: 'put', pathname, access: 'private', addRandomSuffix: false, allowOverwrite: false, cacheControlMaxAge: 31_536_000, ...limits });
    return { url: presignedUrl, headers: { 'Content-Type': type } };
  },
  async link(pathname) {
    const validUntil = Date.now() + HOUR;
    const token = await issueSignedToken({ pathname, operations: ['get'], validUntil });
    return (await presignUrl(token, { operation: 'get', pathname, access: 'private', validUntil })).presignedUrl;
  },
  async size(pathname) {
    try { return (await head(pathname)).size; } catch (e) { if (e instanceof BlobNotFoundError) return null; throw e; }
  },
  async remove(paths) { for (let i = 0; i < paths.length; i += 100) await del(paths.slice(i, i + 100)); },
};
