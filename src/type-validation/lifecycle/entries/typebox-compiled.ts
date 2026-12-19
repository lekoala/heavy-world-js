import { createValidator } from '../implementations/typebox-compiled';
import { runLifecycleMain } from '../runner';

await runLifecycleMain({
  id: 'typebox-compiled',
  strategy: 'TypeBox schema object plus TypeCompiler.Compile',
  lifecyclePlacement: 'schema construction and validator compilation at application initialization',
}, createValidator);
