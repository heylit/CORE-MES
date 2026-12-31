import { useState } from 'react';
import type { HataliTeslimCevabi, HataliTeslimGovdesi, IstasyonHataliParcasi, KaliteIstasyonuSecimi, KarantinaSecimi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, GrupluSecim, Rozet, Simge, useBildirim, type RozetTonu } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';
import { useOlaydanBasim } from '../etiket-merkezi/disari.ts';
import { miktarMetni } from './gorunum.ts';
import { gonderMetni, kaliteyeVerilmedi, terminalYerRozeti } from '../kalite-merkezi/disari.ts';
import { KARANTINA_SORUSU } from './karantina-secimi.tsx';
import type { KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import { reworkIsi } from './ReworkeGonder.tsx';

// 5346 D5: Etiketler penceresinin "Hatalı parçalar" bölümü. Hatalının etiketi terminalden çıkmadan basılır: cihazda yazıcı seçiliyse ona,
// değilse tarayıcının yazdırma penceresinden. Basılmadan iş sürer; bölüm engellemez, yalnız gösterir.
const KARAR: Record<NonNullable<IstasyonHataliParcasi['karar']>, string> = { rework: 'Rework', hurda: 'Hurda', red: 'Red', kabul: 'Kabul edildi', sartli_kabul: 'Şartlı kabul' };
// "Basıldı" soluktur: satırda öne çıkması gereken parçanın yeridir.
const ETIKET: Record<NonNullable<IstasyonHataliParcasi['etiket']>, { ad: string; ton: RozetTonu }> = {
  bekliyor: { ad: 'Etiket bekliyor', ton: 'uyari' }, basildi: { ad: 'Basıldı', ton: 'pasif' }, basilmadi: { ad: 'Basılmadı', ton: 'pasif' },
};
export const MERKEZDE_BEKLIYOR = "Etiket Merkezi > Basılacaklar'da bekliyor";
export const adi = (h: IstasyonHataliParcasi): string => h.lotNo ?? `OP ${String(h.opNo)} hatalısı`;
type Gidis = 'kalite' | 'rework';
const gidisi = (h: IstasyonHataliParcasi): Gidis | null => (h.karar === null && kaliteyeVerilmedi(h.yer) ? 'kalite' : h.sonraki?.durum === 'gonderilebilir' ? 'rework' : null);
// 5429: terminalde işi süren hatalı. Kararı verilmiş, etiketi beklemeyen ve gideceği yer kalmayan (hurda, red, başka
// istasyona ulaşan rework) önceki sayılır; reworkü bu istasyonda bitmemiş parça buradadır.
const YOLU_SUREN: ReadonlySet<string> = new Set<NonNullable<IstasyonHataliParcasi['sonraki']>['durum']>(['istasyon-bekliyor', 'fason', 'gonderilebilir', 'yolda']);
export const guncelHatali = (h: IstasyonHataliParcasi, istasyonId: number): boolean =>
  h.karar === null || h.etiket === 'bekliyor' || (h.sonraki !== null && (YOLU_SUREN.has(h.sonraki.durum) || h.sonraki.islenecekIstasyonId === istasyonId));
// Sunucu gideceği yeri bilemezse seçenekleriyle geri çevirir; kişi aynı kutuda seçer.
interface YerSorusu { alan: keyof HataliTeslimGovdesi; soru: string; secenekler: readonly { id: number; ad: string }[]; secilen: number | null }
function yerSorusu(h: unknown): YerSorusu | null {
  const a = h instanceof ApiHatasi ? (h.govde.ayrinti as KaliteIstasyonuSecimi | KarantinaSecimi | undefined) : undefined;
  if (a?.neden === 'kalite-istasyonu-secilmeli') return { alan: 'hedefIstasyonId', soru: 'Hangi kalite istasyonuna gidiyor?', secenekler: a.istasyonlar, secilen: null };
  return a?.neden === 'karantina-secilmeli' ? { alan: 'karantinaKonumId', soru: KARANTINA_SORUSU, secenekler: a.alanlar, secilen: a.onerilenId } : null;
}

// 5349: parçayı kaliteye ya da kararından sonra rework istasyonuna yollar. Öteki teslimler gibi önce ne, kaç, nereden nereye sorulur (4843).
// Birlikte sorulanlar tek kutudadır; gidilecek yer bir kez seçilir. İşim ekranı reddedilip burada kalanı da yollar; o da kaliteye gider.
const kutudakiGidisi = (h: IstasyonHataliParcasi): Gidis | null => (h.karar === 'red' && kaliteyeVerilmedi(h.yer) ? 'kalite' : gidisi(h));
export function useHataliGonderimi(hatalilar: readonly IstasyonHataliParcasi[]) {
  const { bildir } = useBildirim();
  const [gidis, setGidis] = useState<Gidis>('kalite');
  const [soru, setSoru] = useState<YerSorusu | null>(null);
  const isi = (h: IstasyonHataliParcasi, s: YerSorusu | null): KontrolIsi => {
    const secim = s !== null && s.secilen !== null ? { [s.alan]: s.secilen } : {};
    if (kutudakiGidisi(h) === 'rework') {
      const r = reworkIsi({ id: h.id, ad: adi(h), emirNo: h.uretimEmri.emirNo, adet: h.adet, sonraki: h.sonraki });
      return { ...r, yaz: async () => { await r.yaz(); bildir('tamam', `${adi(h)} yola çıktı.`); } };
    }
    return {
      anahtar: `h${String(h.id)}`, ad: adi(h), bolunmez: adi(h), is: h.uretimEmri.emirNo, miktar: `${miktarMetni(String(h.adet))} adet`,
      nereden: h.yer?.ad ?? 'İstasyon', nereye: 'Kalite', not: h.karar === 'red' ? 'Red parça' : 'Hatalı parça', uyari: true,
      engel: s !== null && s.secilen === null ? s.soru : null,
      yaz: async () => {
        try {
          const c = await korumaliPost<HataliTeslimCevabi>(`/stok/hatali-parcalar/${String(h.id)}/kaliteye-teslim`, secim);
          bildir('tamam', c.yer.durum === 'yolda' ? `${adi(h)} kaliteye yolda.` : `${adi(h)}: ${terminalYerRozeti(c.yer).ad}.`);
          if (c.uyari !== null) bildir('uyari', c.uyari);
        } catch (e) { setSoru(yerSorusu(e)); throw e; }
      },
    };
  };
  const kontrol = useKontrol({
    baslik: gidis === 'kalite' ? 'Kaliteye teslim ediyor musunuz?' : 'Gönderiyor musunuz?', dugme: gidis === 'kalite' ? 'Teslim et' : 'Gönder',
    isler: hatalilar.filter((h) => kutudakiGidisi(h) !== null).map((h) => isi(h, soru)), kapandi: () => setSoru(null),
    ust: soru === null ? null : (
      <div className="tc-stok-onay-ust"><GrupluSecim etiket={soru.soru} secili={soru.secilen} sec={(secilen) => {
        const yeni = { ...soru, secilen }, kutuda = new Set(kontrol.satirlar().map((x) => x.anahtar));
        setSoru(yeni);
        for (const y of hatalilar.map((h) => isi(h, yeni))) if (kutuda.has(y.anahtar)) kontrol.guncelle(y);
      }} gruplar={[{ anahtar: soru.alan, baslik: soru.soru, secenekler: soru.secenekler.map((x) => ({ deger: x.id, baslik: x.ad, simge: 'pin' as const })) }]} /></div>
    ),
  });
  return {
    pencere: kontrol.pencere, suruyor: kontrol.suruyor || kontrol.yenileniyor, acik: kontrol.acik, kapat: kontrol.kapat,
    sor: (h: IstasyonHataliParcasi, ...birlikte: IstasyonHataliParcasi[]) => { setGidis(kutudakiGidisi(h) ?? 'kalite'); setSoru(null); kontrol.sor([h, ...birlikte].map((x) => isi(x, null))); },
  };
}

export function GeriCek({ h, teslim }: { h: IstasyonHataliParcasi; teslim: { id: number; surum: number } }) {
  const { komut } = useStokKomutu((g: { surum: number }) => korumaliPost(`/stok/teslimler/${String(teslim.id)}/iptal-et`, g), `${adi(h)} geri çekildi.`);
  return <Dugme simge="back" yukleniyor={komut.isPending} aria-label={`${adi(h)}: geri çek`} onClick={() => komut.mutate({ surum: teslim.surum })}>Geri çek</Dugme>;
}

// uretimEmriId: açık iş; başka işten kalan hatalı kendi iş numarasıyla yazar. onceki: işi bitenlerin listesi, sayı rozeti soluktur.
export function HataliParcalar({ hatalilar, uretimEmriId, basabilir, basildi, onceki = false }: {
  hatalilar: readonly IstasyonHataliParcasi[]; uretimEmriId: number | null; basabilir: boolean; basildi: () => void; onceki?: boolean;
}) {
  const { bildir } = useBildirim();
  const basim = useOlaydanBasim('hatali-parca');
  const [basilan, setBasilan] = useState<number | null>(null);
  // Az önce basıldığı söylenen kayıt: ikinci dokunuş bilerek ikinci etikettir.
  const [soruldu, setSoruldu] = useState<number | null>(null);
  const gonderim = useHataliGonderimi(hatalilar);
  // Basılan satır listeden inebilir; kâğıdı yazdırma penceresi kapanana kadar durur, yoksa boş çıkar.
  if (hatalilar.length === 0) return <>{basim.sayfalar}</>;
  const bas = async (h: IstasyonHataliParcasi) => {
    setBasilan(h.id);
    const c = await basim.bas(h.id, h.etiket === 'bekliyor' && soruldu !== h.id);
    setBasilan(null);
    setSoruldu(c.durum === 'sor' ? h.id : null);
    if (c.durum === 'gitti') bildir('tamam', basim.tarayicidan ? `${adi(h)}: yazdırma penceresi açıldı; yazıcıyı orada seç.` : `Hatalı etiketi basıldı · ${adi(h)}`);
    else if (c.durum === 'sor') bildir('uyari', `${adi(h)} etiketi az önce basıldı. İkinci etiket için yeniden dokun.`);
    else if (c.durum === 'belirsiz') bildir('uyari', `${adi(h)}: etiket çıktı mı bilinmiyor, yazıcıya bak.`);
    else bildir('hata', `${adi(h)}: ${c.neden}`);
    basildi();
  };
  return (
    <section aria-label={onceki ? 'Önceki hatalı parçalar' : 'Hatalı parçalar'} className="tc-et-hatali">
      <h3><Simge ad="alert" boyut="k" />Hatalı parçalar <Rozet ton={onceki ? 'pasif' : 'hata'}>{hatalilar.length}</Rozet></h3>
      <ul className="tc-et-liste">
        {hatalilar.map((h) => {
          const gidis = gidisi(h);
          const yer = h.karar !== null || h.yer === null || gidis === 'kalite' ? null : terminalYerRozeti(h.yer);
          return (
            <li key={h.id}>
              <span className="tc-et-ana">
                <b><span className="tc-et-kod">{adi(h)}</span> <span className="tc-et-hatali-adet">· {miktarMetni(String(h.adet))} adet</span></b>
                <small>{[
                  h.uretimEmri.id === uretimEmriId ? null : h.uretimEmri.emirNo, h.neden, gidis === 'kalite' ? 'Kaliteye teslim edilmedi' : h.karar === null ? 'Karar bekliyor' : KARAR[h.karar],
                  !basabilir && h.etiket === 'bekliyor' ? MERKEZDE_BEKLIYOR : null,
                ].filter((x) => x !== null).join(' · ')}</small>
              </span>
              <span className="tc-et-eylem">
                <span className="tc-et-rozetler">
                  {yer === null ? null : <Rozet ton={yer.ton}>{yer.ad}</Rozet>}
                  {h.sonraki?.durum === 'yolda' ? <Rozet ton="bilgi">Yolda{h.sonraki.hedef === null ? '' : ` · ${h.sonraki.hedef}`}</Rozet> : null}
                  {h.etiket === null ? null : <Rozet ton={ETIKET[h.etiket].ton}>{ETIKET[h.etiket].ad}</Rozet>}
                </span>
                <span className="tc-et-dugmeler">
                  {basabilir ? (
                    <Dugme simge="printer" tur={h.etiket === 'bekliyor' ? 'birincil' : 'ikincil'} disabled={basim.basiyor && basilan !== h.id} yukleniyor={basilan === h.id}
                      aria-label={`${adi(h)}: ${h.etiket === 'basildi' ? 'hatalı etiketini yeniden bas' : 'hatalı etiketini yazdır'}`} onClick={() => { void bas(h); }}>
                      {h.etiket === 'basildi' ? 'Yeniden bas' : 'Hatalı etiketini yazdır'}
                    </Dugme>
                  ) : null}
                  {gidis === null ? null : (
                    <Dugme simge="truck" tur={basabilir && h.etiket === 'bekliyor' ? 'ikincil' : 'birincil'} disabled={gonderim.suruyor}
                      aria-label={`${adi(h)}: ${gidis === 'kalite' ? 'kaliteye teslim et' : gonderMetni(h.sonraki?.hedef ?? null)}`} onClick={() => gonderim.sor(h)}>
                      {gidis === 'kalite' ? 'Kaliteye teslim et' : gonderMetni(h.sonraki?.hedef ?? null)}
                    </Dugme>
                  )}
                  {h.karar === null && h.yer?.teslim ? <GeriCek h={h} teslim={h.yer.teslim} /> : null}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      {basim.sayfalar}
      {gonderim.pencere}
    </section>
  );
}
