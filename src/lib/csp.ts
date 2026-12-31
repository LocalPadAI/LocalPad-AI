/** Model weights come from Hugging Face, which redirects to its own CDN hosts. Nothing else is contacted. */
const MODEL_HOSTS = 'https://huggingface.co https://*.hf.co';

export const WORKER_CSP = `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' ${MODEL_HOSTS}`;

export function pageCsp(nonce: string, dev: boolean): string {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'wasm-unsafe-eval'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`, // Motion and Radix set inline style attributes
    `img-src 'self' blob: data:`,
    `font-src 'self'`,
    `worker-src 'self' blob:`,
    `connect-src 'self' ${MODEL_HOSTS}${dev ? ' ws:' : ''}`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ].join('; ');
}
