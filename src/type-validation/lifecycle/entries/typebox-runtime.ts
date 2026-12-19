import { createValidator } from '../implementations/typebox-runtime';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'typebox-runtime',
  strategy: 'TypeBox schema object plus Value.Check',
  lifecyclePlacement: 'schema construction at application initialization; validation interpreted at runtime',
}, createValidator);
