import { createValidator } from '../implementations/structured-clone-control';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'structured-clone-control',
  strategy: 'deep-copy control without validation',
  lifecyclePlacement: 'copying happens on every validation-shaped operation at runtime',
}, createValidator);
