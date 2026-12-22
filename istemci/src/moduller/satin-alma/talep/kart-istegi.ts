// 4701: talep kaleminin hizmet kartı. Yeni kart sayfası bu adresle yeni sekmede dolu açılır; kaydedilen kart `kalem` anahtarıyla
// duyurulur ve açık kalan talep formu onu o kaleme işler. Yeni sekme geri dönemez (noopener), bu yüzden haber sekmeler arası kanaldan gider.
const YENI_KART_YOLU = '/malzemeler/yeni';
const KANAL = 'tmi-talep-kart-istegi';

export interface HizmetKartiIstegi { ad: string; birim: string | null; logoKodu: string | null; kategori: string | null; kalem: string | null }
export interface AcilanKart { kalem: string; kod: string; ad: string; birim: string }

export function hizmetKartiYolu(o: { ad?: string; birim?: string; logoKodu?: string; kategori?: string; kalem?: string }): string {
  const q = new URLSearchParams({ tur: 'hizmet' });
  for (const k of ['ad', 'birim', 'logoKodu', 'kategori', 'kalem'] as const) { const v = o[k]?.trim(); if (v) q.set(k, v); }
  return `${YENI_KART_YOLU}?${q.toString()}`;
}

export function hizmetKartiIstegi(arama: URLSearchParams): HizmetKartiIstegi {
  const al = (k: string): string | null => arama.get(k)?.trim() || null;
  return { ad: al('ad') ?? '', birim: al('birim'), logoKodu: al('logoKodu'), kategori: al('kategori'), kalem: al('kalem') };
}

const acilanKartMi = (d: unknown): d is AcilanKart => typeof d === 'object' && d !== null
  && (['kalem', 'kod', 'ad', 'birim'] as const).every((k) => typeof (d as Record<string, unknown>)[k] === 'string');

export function kartAcildiDuyur(k: AcilanKart): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const kanal = new BroadcastChannel(KANAL);
  kanal.postMessage(k);
  kanal.close();
}

export function kartAcildiDinle(f: (k: AcilanKart) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const kanal = new BroadcastChannel(KANAL);
  kanal.addEventListener('message', (o: MessageEvent<unknown>) => { if (acilanKartMi(o.data)) f(o.data); });
  return () => { kanal.close(); };
}
