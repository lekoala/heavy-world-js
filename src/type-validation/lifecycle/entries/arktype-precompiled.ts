import { createValidator } from '../implementations/arktype-precompiled';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'arktype-precompiled',
  strategy: 'ArkType definitions precompiled by @ark/aot during bundling',
  lifecyclePlacement: 'type construction/compilation moved to application bundling',
}, createValidator);
