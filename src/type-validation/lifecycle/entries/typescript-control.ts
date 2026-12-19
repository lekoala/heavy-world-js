import { createValidator } from '../implementations/typescript-control';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'typescript-control',
  strategy: 'unsafe TypeScript annotation-only control',
  lifecyclePlacement: 'no runtime validation work',
}, createValidator);
