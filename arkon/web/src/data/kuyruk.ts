/* Gönderim kuyruğu öğesinin sahibi. Ortak tablette bir kişinin bağlantısızken yaptığı yazma, sonra giren kişinin oturumuyla
   gönderilmemeli: sunucu kişi alanlarını oturumdan yazar, kayıt yanlış kişiye geçer. Öğe yalnız kuyruğa alan kişinin oturumunda
   gönderilir; başkasının oturumunda kuyrukta bekler. Sahipsiz öğe (bu sürümden önce kuyruğa girmiş) eskisi gibi gider. */
export interface SahipliOge { uid?: string }

export function kuyrukGonderilir(oge: SahipliOge, oturumdaki: string | null | undefined): boolean {
  if (oge.uid === undefined) return true;
  return oturumdaki !== null && oturumdaki !== undefined && oge.uid === oturumdaki;
}

/* 4724: bağlantı yokken verilen lot kararı kuyruk öğesinin kendisinde durur (`karar`), sonuç belgesinin aynasında durmaz. Kuyruk öğesi
   belgenin gönderim anındaki halini yollar; terminalin ilerleme yazımı (durdurma, bitirme) aynayı kararsız belgeyle değiştirince karar
   sessizce siliniyordu. Öğede durunca kararı veren kişinin oturumuyla gider ve reddi ilerlemeyi düşürmez. */
export interface KararliOge extends SahipliOge { op?: string; store?: string; id?: string; karar?: unknown }

// Sunucunun henüz kaydetmediği (kayıt numarası basılmamış) lot kararı.
export function kayitsizKarar(belge: unknown): unknown {
  const lk = belge && typeof belge === 'object' ? (belge as { lotKarari?: unknown }).lotKarari : undefined;
  return lk && typeof lk === 'object' && !(lk as { kayit?: unknown }).kayit ? lk : undefined;
}
export function karariAyir<T>(belge: T): T {
  if (kayitsizKarar(belge) === undefined) return belge;
  const { lotKarari: _karar, ...kalan } = belge as T & { lotKarari?: unknown };
  return kalan as T;
}
// Okunan belge bekleyen kararı da taşır; belgeyi okuyup geri yazan (ortak cihazda başka kişi olabilir) aynı kararı ikinci kez göndermez.
export const kararKuyrukta = (kuyruk: readonly KararliOge[], kimlik: string, karar: unknown): boolean =>
  kuyruk.some((x) => x.op === 'put' && x.store === 'results' && x.id === kimlik && x.karar !== undefined && (x.karar as { at?: unknown }).at === (karar as { at?: unknown }).at);
// Kuyrukta bekleyen karar ekranda belgeyle birlikte görünür; kaydı olan karar değişmez.
export function bekleyenKararla<T>(belge: T, kuyruk: readonly KararliOge[], kimlik: string): T {
  const oge = kuyruk.filter((x) => x.op === 'put' && x.store === 'results' && x.id === kimlik && x.karar !== undefined).at(-1);
  if (oge === undefined || (belge as { lotKarari?: { kayit?: unknown } } | undefined)?.lotKarari?.kayit) return belge;
  return { ...(belge ?? { id: kimlik }), lotKarari: oge.karar } as T;
}
