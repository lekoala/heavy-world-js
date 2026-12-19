import { createValidator } from '../implementations/zod-runtime';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'zod-runtime',
  strategy: 'Zod strict object safeParse',
  lifecyclePlacement: 'schema construction at application initialization; validation executed by schema runtime',
}, createValidator);
