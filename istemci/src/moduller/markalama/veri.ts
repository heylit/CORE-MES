import type { HataGovdesi } from '#paylasilan/hata.ts';
import { ApiHatasi, OTURUM_BITTI } from '../../ortak/veri/api.ts';

// İkili cevap `api` ile okunmaz (JSON bekler); çizim modülündeki okuyucunun aynısı. `api`'ye ikili okuma eklenince kalkar.
export async function ikiliOku(yol: string, sinyal?: AbortSignal): Promise<Uint8Array> {
  const cevap = await fetch(`/api${yol}`, { credentials: 'include', ...(sinyal ? { signal: sinyal } : {}) });
  if (!cevap.ok) {
    if (cevap.status === 401) window.dispatchEvent(new CustomEvent(OTURUM_BITTI));
    let govde: unknown = null;
    try { govde = await cevap.json(); } catch { /* gövdesiz ya da vekil sayfası */ }
    const hataMi = govde !== null && typeof govde === 'object' && 'kod' in govde && 'mesaj' in govde && typeof govde.mesaj === 'string';
    throw new ApiHatasi(cevap.status, hataMi ? govde as HataGovdesi : null);
  }
  return new Uint8Array(await cevap.arrayBuffer());
}
