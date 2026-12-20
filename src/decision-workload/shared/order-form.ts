export function parseRawItemsText(value: string): Array<{ sku: string; quantity: string; unitPriceCents: string }> {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [sku = '', quantity = '', unitPriceCents = ''] = line.split(',').map((part) => part.trim());
    return { sku, quantity, unitPriceCents };
  });
}
