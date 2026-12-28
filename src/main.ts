import { createCmsStub, randomBehavior } from './cms/cms-stub.ts';
import { withTimeoutAndRetry } from './cms/resilient-cms.ts';
import { loadConfig } from './config.ts';
import { buildApp } from './http/app.ts';
import { sampleCmsCards, sampleOwnership } from './sample-data.ts';
import { createCardDirectory } from './service/card-directory.ts';
import { createCardService } from './service/card-service.ts';

const config = loadConfig(process.env);

const cms = createCmsStub(
  sampleCmsCards,
  randomBehavior({
    timeoutRate: config.CMS_TIMEOUT_RATE,
    maxApplySeconds: config.CMS_MAX_APPLY_SECONDS,
  }),
);
const service = createCardService(createCardDirectory(sampleOwnership), withTimeoutAndRetry(cms));

// Local only: the customer ID header is trusted, so this must not be open to the network.
await buildApp(service, { level: 'info' }).listen({ port: config.PORT, host: '127.0.0.1' });
