/// <reference lib="webworker" />
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';
import { FILES } from './files';

// Everything the model does happens in here, away from the page.
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (event: MessageEvent) => {
  // The page can't see what a worker loads, and needs the list to open again without a connection.
  if (event.data === FILES) event.ports[0]?.postMessage(performance.getEntriesByType('resource').map((e) => e.name));
  else handler.onmessage(event);
};
