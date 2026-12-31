const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** Tests set this to see the live drawings on machines that have no graphics card. */
export const forced = (): boolean => {
  try { return localStorage.getItem('localpad-gl') === 'always'; } catch { return false; }
};

/** True when WebGL runs on the processor. The live drawings would slow the whole page down there. */
export function isSoftware(gl: WebGL2RenderingContext): boolean {
  if (forced()) return false;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const software = SOFTWARE.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  if (software) gl.getExtension('WEBGL_lose_context')?.loseContext();
  return software;
}
