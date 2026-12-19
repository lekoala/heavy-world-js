import { createValidator } from '../implementations/arktype-runtime';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'arktype-runtime',
  strategy: 'ArkType type definitions invoked in application initialization',
  lifecyclePlacement: 'type construction/compilation at application initialization',
}, createValidator);
