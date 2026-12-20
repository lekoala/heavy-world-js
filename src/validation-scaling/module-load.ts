const variant = process.argv[2] ?? 'manual';
const scale = process.argv[3] ?? 'small';

if (variant !== 'none') {
  await import(`./${variant}/${scale}.ts`);
}

console.log(JSON.stringify({ ready: true, variant, scale }));

export {};
