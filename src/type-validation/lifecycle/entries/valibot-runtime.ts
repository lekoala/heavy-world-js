import { createValidator } from '../implementations/valibot-runtime';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'valibot-runtime',
  strategy: 'Valibot strict object safeParse',
  lifecyclePlacement: 'schema construction at application initialization; validation executed by schema runtime',
}, createValidator);
