import { parentPort } from "node:worker_threads";
import { SearchIndex, type SearchJob } from "./search-index.js";
const index = new SearchIndex();
const port = parentPort!;
port.on("message", (job: SearchJob) => {
  if ("request" in job) port.postMessage(index.search(job.request));
  else {
    index.update(job.changes, job.seed);
    port.postMessage(null);
  }
});
