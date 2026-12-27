// Ses dosyasının adı okuduğu cümlenin özetidir: cümle değişince eski ses eşleşmez, balonda yazmayan söz okunmaz.
// Özet eşzamanlıdır; tarayıcının kendi özeti (crypto.subtle) düz http ile açılan atölye tabletinde yoktur.
export function sesAdi(metin: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < metin.length; i += 1) {
    const k = metin.charCodeAt(i);
    a = Math.imul(a ^ k, 2654435761);
    b = Math.imul(b ^ k, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return [b, a].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}
