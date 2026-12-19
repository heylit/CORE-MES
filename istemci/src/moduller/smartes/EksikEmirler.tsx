import { useEffect, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { EksikEmirAlCevabi, EksikEmirlerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { CokSatir, DurumKutusu, Dugme, Girdi, IsaretKutusu, MalzemeSecici, Pencere, Rozet, Secim, Tablo, tabloCsvSatirlari, useBildirim, useIzgaraListesi, type SeciliKayit, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { YOK, sayiMetni, zamanMetni } from './gosterim.ts';
import './smartes.css';

type Grup = EksikEmirlerCevabi['gruplar'][number];
type Satir = Grup['satirlar'][number];
// Sunucunun varsayılan sayfa boyu; istemci zod taşıyan sözleşmeden değer almaz.
const SAYFA_BOYU = 100;
const anahtar = (sayfa: number, ara: string, eksik: string) => ['smartes', 'eksik-emirler', sayfa, ara, eksik] as const;
// 4597: arama ve eksik süzgeci sunucuda bütün listeye uygulanır; sayfa boyu kadar grup gelir.
const eksikYolu = (sayfa: number, ara: string, eksik: string): string => {
  const q = new URLSearchParams({ sayfa: String(sayfa), sayfaBoyu: String(SAYFA_BOYU) });
  if (ara !== '') q.set('ara', ara);
  if (eksik !== '') q.set('eksik', eksik);
  return `/smartes/eksik-emirler?${q.toString()}`;
};
// Sunucunun grup sınırı (EKSIK_GRUP_SINIRI 5000): CSV en çok bu kadar sayfa toplar.
const CSV_SAYFA_SINIRI = 50;

// Eksik kodu sunucunun alım kuralındandır (ALIM_EKSIKLERI); metin, yapılacak iş ve gidilecek yer burada. ":" sonrası sunucunun iletisi.
type Yapilacak = { metin: string; yol?: string; eylem?: 'karta-bagla' | 'elle-bagla' };
const EKSIK: Record<string, { metin: string; yap: Yapilacak }> = {
  'stok-yok': { metin: 'SmartES stok kodu çözülemedi', yap: { metin: 'SmartES’te iş emrinin stok kartına bakın' } },
  'kart-yok': { metin: 'Kart bağlı değil', yap: { metin: 'Karta bağla', eylem: 'karta-bagla' } },
  'kart-ad': { metin: 'Kart adı SmartES’teki adla tutmuyor', yap: { metin: 'Karta bağla', eylem: 'karta-bagla' } },
  'kart-farkli': { metin: 'Satırlar farklı kartlara düşüyor', yap: { metin: 'SmartES’te stok kodlarını birleştirin' } },
  'operasyon-kodu': { metin: 'Operasyon kodu okunamadı', yap: { metin: 'Elle bağla', eylem: 'elle-bagla' } },
  'operasyon-tipi': { metin: 'Operasyon eşlemesi yok', yap: { metin: 'Operasyon eşlemesine git', yol: '/smartes/eslemeler?tur=operasyon-tipi' } },
  'rota-yok': { metin: 'Kartın yürürlükte rotası yok', yap: { metin: 'Rota aç', yol: '/recete-rota' } },
  'rota-adimi': { metin: 'Rota adımı yok', yap: { metin: 'Elle bağla', eylem: 'elle-bagla' } },
  adet: { metin: 'Adet yok', yap: { metin: 'SmartES’te adedi girin' } },
  'core-acik-emir': { metin: 'Aynı parçanın CORE emri açık; çift sayım olmasın', yap: { metin: 'Emri aç', yol: '/uretim-emirleri' } },
  'core-grubu': { metin: 'Grubun bir kısmı CORE’un gönderdiği emirden', yap: { metin: 'Üretim emrine bakın', yol: '/uretim-emirleri' } },
  'emir-acik': { metin: 'Grubun emri açık; yeni satır bekliyor', yap: { metin: 'Üretim emrine bakın', yol: '/uretim-emirleri' } },
  kisi: { metin: 'Senkronu açan kişi yok', yap: { metin: 'CORE’a al ile açın' } },
  acilamadi: { metin: 'Emir açılamadı', yap: { metin: 'Nedeni giderip CORE’a al' } },
  'bag-koptu': { metin: 'CORE emri silinmiş', yap: { metin: 'Bilgi' } },
  'devir-yok': { metin: 'Önceki adımın açılış tabanı yok', yap: { metin: 'Bilgi' } },
  taban: { metin: 'Açılış öncesi üretim yazılamadı', yap: { metin: 'Bilgi' } },
  'parca-is-emri': { metin: 'İş emri rotanın yalnız bir kısmını taşıyor', yap: { metin: 'Elle bağla', eylem: 'elle-bagla' } },
  // 4619: alınmış emirde geçmiş sayım; ":" sonrası sunucunun iletisidir ("Sayım farkı: ..." ya da okuma hatası), metin onun kendisi.
  'gecmis-sayim': { metin: 'Geçmiş sayım', yap: { metin: 'Emirde elle geçmiş giriş' } },
};
// 4598: CORE açılış engeli kişiye neyi kapatacağını söyler; gerekçe ve elle geçiş CORE'a al penceresinde.
const AYRI_IS_GEREKCE_EN_AZ = 10;
// 4608: SmartES kodu tür içi sıradır (TRN30), OP numarası rotadaki sıradır; ikisi yan yana görünür. Kod yoksa (tipsiz adım) parantez yok.
export const adimMetni = (a: { opNo: number; ad: string; smartesKodu: string | null }): string =>
  `OP ${String(a.opNo)} ${a.ad}${a.smartesKodu === null ? '' : ` (${a.smartesKodu})`}`;
export function eksikBilgisi(kod: string): { metin: string; yap: Yapilacak } {
  const [ana = kod, ...ek] = kod.split(':');
  if (ana === 'core-acik-emir' && ek.length > 0) {
    return { metin: `Aynı parçanın CORE emri açık: ${ek.join(':').trim()}; çift sayım olmasın`, yap: { metin: 'Engelleyen emri gör', eylem: 'elle-bagla' } };
  }
  const e = EKSIK[ana] ?? { metin: ana, yap: { metin: '' } };
  if (ana === 'gecmis-sayim' && ek.length > 0) return { ...e, metin: ek.join(':').trim() };
  return ek.length === 0 ? e : { ...e, metin: `${e.metin}: ${ek.join(':').trim()}` };
}

// Sekmedeki sayı: senkron açıkken bekleyen grup sayısı; kapalıyken ya da yetki yokken sekme gösterilmez (null).
export function smartesEksikSayisi(d: EksikEmirlerCevabi | undefined): number | null {
  return d === undefined || d.durum === 'kapali' ? null : d.toplam;
}
export function useSmartesEksik(sayfa = 1, etkin = true, suzgec: { ara: string; eksik: string } = { ara: '', eksik: '' }) {
  return useQuery({
    queryKey: anahtar(sayfa, suzgec.ara, suzgec.eksik),
    queryFn: () => api.get<EksikEmirlerCevabi>(eksikYolu(sayfa, suzgec.ara, suzgec.eksik)),
    enabled: etkin,
    retry: false,
    placeholderData: keepPreviousData,
  });
}
// Süzülmüş bütün liste (arama ve çip) sunucudan sayfa sayfa toplanır; CSV ve sütun süzgeci kullanır.
async function butunListe(ara: string, eksik: string): Promise<Grup[]> {
  const hepsi: Grup[] = [];
  for (let s = 1; s <= CSV_SAYFA_SINIRI; s += 1) {
    const c = await api.get<EksikEmirlerCevabi>(eksikYolu(s, ara, eksik));
    hepsi.push(...c.gruplar);
    if (c.gruplar.length === 0 || hepsi.length >= c.toplam) break;
  }
  return hepsi;
}
// Her tuşta bütün liste yeniden kurulmasın: arama yazım durunca gider.
function useGecikmeli(deger: string, ms: number): string {
  const [g, gYaz] = useState(deger);
  useEffect(() => {
    const t = setTimeout(() => { gYaz(deger); }, ms);
    return () => { clearTimeout(t); };
  }, [deger, ms]);
  return g;
}

function useCoreaAl(bitti: () => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    // 4584 md4: projeId verilmezse SmartES projesi kodla eşlenir; null projesiz açar.
    mutationFn: (g: { grup: string; elle: { smartesId: number; opNo: number }[]; malzemeId?: number | null; projeId?: number | null; ayriIs?: { gerekce: string } }) => api.post<EksikEmirAlCevabi>(
      `/smartes/eksik-emirler/${encodeURIComponent(g.grup)}/al`,
      { elle: g.elle, malzemeId: g.malzemeId ?? null, ...(g.projeId === undefined ? {} : { projeId: g.projeId }), ...(g.ayriIs === undefined ? {} : { ayriIs: g.ayriIs }) },
      { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (r) => {
      if (r.tur === 'acildi') {
        bildir('tamam', `CORE emri açıldı: ${r.emir.no}.${r.uyarilar.length > 0 ? ` ${r.uyarilar.join(' ')}` : ''}`);
        bitti();
      } else {
        bildir('uyari', `Açılmadı: ${r.eksikler.length > 0 ? eksikBilgisi(r.eksikler[0]!).metin : 'eksik var'}.`);
      }
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'CORE’a alınamadı')); },
    onSettled: () => Promise.all([istemci.invalidateQueries({ queryKey: ['smartes', 'eksik-emirler'] }), istemci.invalidateQueries({ queryKey: ['uretim-emirleri'] })]),
  });
}

// 4584: "Yok say" (gerekçe zorunlu) ve geri alma; CORE'a al ile aynı yetki.
function useEksikKarari(bitti: () => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    mutationFn: (k: { grup: string; tur: 'yok-say' | 'geri-al'; gerekce?: string }) => api.post<{ tur: string }>(
      `/smartes/eksik-emirler/${encodeURIComponent(k.grup)}/${k.tur}`, k.tur === 'yok-say' ? { gerekce: k.gerekce ?? '' } : {}, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (_r, k) => { bildir('tamam', k.tur === 'yok-say' ? `${k.grup} yok sayıldı.` : `${k.grup} yeniden alınacak.`); bitti(); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Kaydedilemedi')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: ['smartes', 'eksik-emirler'] }),
  });
}

function NeEksik({ g }: { g: Grup }) {
  if (g.yokSayildi !== null) return <Rozet ton="bilgi">{`Yok sayıldı: ${g.yokSayildi.gerekce}`}</Rozet>;
  const ilk = g.eksikler[0];
  if (ilk === undefined) return <Rozet ton="bilgi">Sırada</Rozet>;
  const hepsi = g.eksikler.map((e) => eksikBilgisi(e).metin).join('\n');
  return (
    <span className="tc-gd-yigin" title={hepsi}>
      <Rozet ton="uyari">{eksikBilgisi(ilk).metin}</Rozet>
      {g.eksikler.length > 1 && <span className="tc-sm-not">{`+${String(g.eksikler.length - 1)} eksik daha`}</span>}
    </span>
  );
}

function NeYapilmali({ g, ac, yetkiler }: { g: Grup; ac: () => void; yetkiler: { kart: boolean; al: boolean } }) {
  if (g.alinanEmir !== null) return <Link className="tc-sg-baglanti" to={`/uretim-emirleri/${String(g.alinanEmir.id)}`}>Emri aç</Link>;
  if (g.yokSayildi !== null) return yetkiler.al ? <Dugme simge="route" onClick={(o) => { o.stopPropagation(); ac(); }}>Geri al</Dugme> : null;
  const ilk = g.eksikler[0];
  if (ilk === undefined) return null;
  const y = eksikBilgisi(ilk).yap;
  if (y.yol !== undefined) return <Link className="tc-sg-baglanti" to={y.yol}>{y.metin}</Link>;
  if (y.eylem === 'karta-bagla') return yetkiler.kart ? <Dugme simge="route" onClick={(o) => { o.stopPropagation(); ac(); }}>{y.metin}</Dugme> : <span className="tc-sm-not">{`${y.metin} (malzeme kartı yazma yetkisi gerekir)`}</span>;
  if (y.eylem === 'elle-bagla') return yetkiler.al ? <Dugme simge="route" onClick={(o) => { o.stopPropagation(); ac(); }}>{y.metin}</Dugme> : <span className="tc-sm-not">{`${y.metin} (üretim emri açma yetkisi gerekir)`}</span>;
  return <span className="tc-sm-not">{y.metin}</span>;
}

// Satır ayrıntısı: SmartES operasyonları ile bağlandıkları (ya da bağlanamadıkları) rota adımları yan yana. Kart bağlama ve elle bağ burada.
function GrupAyrintisi({ g, yetkiler, kapat }: { g: Grup; yetkiler: { kart: boolean; al: boolean }; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [kart, kartYaz] = useState<SeciliKayit | null>(null);
  const [elle, elleYaz] = useState<Record<number, number>>({});
  // 4584: genel stoklu (aparat) grupta kart yalnız bu alım için seçilir; kartın SmartES koduna yazılmaz.
  const [alimKarti, alimKartiYaz] = useState<SeciliKayit | null>(null);
  const [gerekce, gerekceYaz] = useState('');
  // 4584 md4: '' SmartES projesiyle eşleşen (otomatik), 'yok' projesiz, sayı elle seçilen aktif proje.
  const [proje, projeYaz] = useState('');
  // 4598 (karar a): aynı parçanın açık CORE emrine rağmen "Bu ayrı bir iş; yine de aç" (gerekçe zorunlu, yalnız bu istekte).
  const [ayriIs, ayriIsYaz] = useState(false);
  const [ayriGerekce, ayriGerekceYaz] = useState('');
  const coreAcik = g.eksikler.some((e) => e.split(':')[0] === 'core-acik-emir');
  const ayriEksik = ayriIs && ayriGerekce.trim().length < AYRI_IS_GEREKCE_EN_AZ;
  const projeler = useQuery({
    queryKey: ['smartes', 'eksik-emirler', 'proje-secenekleri'],
    queryFn: () => api.get<{ projeler: { id: number; kod: string; ad: string }[] }>('/smartes/eksik-emirler/proje-secenekleri'),
    enabled: yetkiler.al && g.yokSayildi === null && g.alinanEmir === null,
  });
  const projeId = proje === '' ? undefined : proje === 'yok' ? null : Number(proje);
  // Elle seçim pencerenin CORE projesi alanında görünür (eşleşme bilgisi yerine emrin açılacağı proje).
  const elleProje = projeId === undefined ? undefined : projeId === null ? null : projeler.data?.projeler.find((p) => p.id === projeId);
  const coreProjeMetni = elleProje === undefined ? (g.coreProje === null ? (g.projeBilgisi ?? YOK) : `${g.coreProje.kod} - ${g.coreProje.ad}`)
    : elleProje === null ? 'Projesiz (elle seçildi)' : `Elle seçilen: ${elleProje.kod} - ${elleProje.ad}`;
  const al = useCoreaAl(kapat);
  const karar = useEksikKarari(kapat);
  const bagla = useMutation({
    mutationFn: (malzemeId: number) => api.post<{ smartesKodu: string }>(`/smartes/eksik-emirler/${encodeURIComponent(g.grup)}/karta-bagla`, { malzemeId }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (r) => { bildir('tamam', `${r.smartesKodu} karta bağlandı.`); kartYaz(null); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Karta bağlanamadı')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: ['smartes', 'eksik-emirler'] }),
  });
  const kartEksik = g.eksikler.some((e) => e === 'kart-yok' || e === 'kart-ad');
  const kartSecilir = g.eksikler.some((e) => ['stok-yok', 'kart-yok', 'kart-ad', 'kart-farkli'].includes(e));
  const rota = (g.rota ?? []).filter((a) => !a.sayimsiz);
  const opAdi = (opNo: number | null) => {
    if (opNo === null) return null;
    const a = (g.rota ?? []).find((x) => x.opNo === opNo);
    return a === undefined ? `OP ${String(opNo)}` : adimMetni(a);
  };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'op', baslik: 'SmartES operasyonu', sabit: 'sol', kartTamSatir: true, hucre: (s) => <span className="tc-gd-yigin"><span className="mono">{s.operasyon ?? YOK}</span><span className="tc-sm-not">{s.no}</span></span> },
    {
      anahtar: 'adim', baslik: 'CORE rota adımı', kartTamSatir: true, hucre: (s) => {
        // 4607: kuralla bağlı satır da seçilir (seçili değer kuralın adımı); yalnız kuraldan farklı seçilen bağ `elle` olarak gider.
        if (!yetkiler.al || rota.length === 0) return s.opNo === null ? <Rozet ton="hata">Bağlanamadı</Rozet> : <span>{opAdi(s.opNo)}</span>;
        const secili = elle[s.smartesId] ?? s.opNo;
        return (
          <span className="tc-se-adim">
            <Secim
              etiket={`${s.operasyon ?? s.no} için rota adımı`} bosSecenek="Kuralla" value={secili === null ? '' : String(secili)}
              secenekler={rota.map((a) => ({ deger: String(a.opNo), baslik: adimMetni(a) }))}
              onChange={(o) => {
                const d = o.target.value;
                elleYaz((e) => { const y = { ...e }; if (d === '' || Number(d) === s.opNo) delete y[s.smartesId]; else y[s.smartesId] = Number(d); return y; });
              }}
            />
            {elle[s.smartesId] === undefined ? null : <Rozet ton="bilgi">Elle</Rozet>}
          </span>
        );
      },
    },
    { anahtar: 'yer', baslik: 'İstasyon · makine', kartTamSatir: true, hucre: (s) => <span className="mono tc-se-kirilir">{`${s.istasyon ?? YOK} · ${s.makine ?? YOK}`}</span> },
    { anahtar: 'sayi', baslik: 'Üretilen', hizala: 'sag', hucre: (s) => sayiMetni(s.uretilen) },
    {
      anahtar: 'eksik', baslik: 'Eksik', kartTamSatir: true, hucre: (s) => (s.eksikler.length === 0 ? null : (
        <span className="tc-gd-yigin">{s.eksikler.map((e) => <span key={e}>{eksikBilgisi(e).metin}</span>)}</span>
      )),
    },
  ];
  const elleListe = Object.entries(elle).map(([smartesId, opNo]) => ({ smartesId: Number(smartesId), opNo }));
  return (
    <div className="tc-smartes tc-se-ayrinti">
      <dl className="tc-smartes-liste">
        <div><dt>Stok kodu</dt><dd>{g.stok ?? YOK}</dd></div>
        <div><dt>Stok adı</dt><dd>{g.stokAdi ?? YOK}</dd></div>
        {g.takipNo === null ? null : <div><dt>Takip no</dt><dd>{g.takipNo}</dd></div>}
        <div><dt>CORE kartı</dt><dd>{g.kart === null ? 'Bağlı değil' : `${g.kart.kod}${g.kart.ad === null ? '' : ` - ${g.kart.ad}`}`}</dd></div>
        <div><dt>SmartES projesi</dt><dd>{g.smartesProje ?? YOK}</dd></div>
        <div><dt>CORE projesi</dt><dd>{coreProjeMetni}</dd></div>
        <div><dt>Adet · termin</dt><dd>{`${sayiMetni(g.adet)} · ${g.termin === null ? YOK : zamanMetni(g.termin)}`}</dd></div>
      </dl>
      {g.alinanEmir !== null && (
        <div className="tc-se-bagla">
          <span className="tc-sm-not">Emir CORE’da açık. SmartES ile CORE arasındaki fark kendiliğinden yazılmaz; emirde elle geçmiş girişle kapatın, toplam eşitlenince satır bu listeden düşer.</span>
          <Link className="tc-sg-baglanti" to={`/uretim-emirleri/${String(g.alinanEmir.id)}`}>Emri aç</Link>
        </div>
      )}
      {kartEksik && (yetkiler.kart ? (
        <div className="tc-se-bagla">
          <MalzemeSecici etiket="Bağlanacak kart" yerTutucu="Bağlanacak kart" deger={kart} sec={(k) => { kartYaz(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad }); }} />
          <Dugme tur="birincil" simge="route" disabled={kart === null} yukleniyor={bagla.isPending} onClick={() => { if (kart !== null) bagla.mutate(kart.id); }}>Karta bağla</Dugme>
          <Link className="tc-sg-baglanti" to="/malzemeler/yeni">Yeni kart aç</Link>
        </div>
      ) : <p className="tc-sm-not">Kartı bağlamak malzeme kartı yazma yetkisi ister.</p>)}
      {g.yokSayildi !== null && (
        <div className="tc-se-bagla">
          <span>{`Yok sayıldı: ${g.yokSayildi.gerekce} (${g.yokSayildi.kisi ?? YOK}, ${zamanMetni(g.yokSayildi.zaman)})`}</span>
          {yetkiler.al && <Dugme simge="route" yukleniyor={karar.isPending} onClick={() => { karar.mutate({ grup: g.grup, tur: 'geri-al' }); }}>Geri al</Dugme>}
        </div>
      )}
      {yetkiler.al && g.yokSayildi === null && g.alinanEmir === null && kartSecilir && (
        <div className="tc-se-bagla">
          <MalzemeSecici etiket="Yalnız bu alım için kart" yerTutucu="Yalnız bu alım için kart" deger={alimKarti} sec={(k) => { alimKartiYaz(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad }); }} />
          <span className="tc-sm-not">Genel stoklu (aparat) emir için; kartın SmartES kodu değişmez.</span>
          <Link className="tc-sg-baglanti" to="/malzemeler/yeni">Yeni malzeme aç</Link>
        </div>
      )}
      {yetkiler.al && g.yokSayildi === null && g.alinanEmir === null && (
        <div className="tc-se-bagla">
          <Secim
            etiket="Emrin projesi" value={proje} onChange={(o) => { projeYaz(o.target.value); }}
            secenekler={[
              { deger: '', baslik: g.coreProje === null ? 'SmartES projesi eşleşmedi: projesiz' : `SmartES projesiyle: ${g.coreProje.kod}` },
              { deger: 'yok', baslik: 'Projesiz' },
              ...(projeler.data?.projeler ?? []).map((p) => ({ deger: String(p.id), baslik: `${p.kod} - ${p.ad}` })),
            ]}
          />
        </div>
      )}
      {coreAcik && g.acikEmirler.length > 0 && (
        <div className="tc-se-acik-emirler">
          <p className="tc-sm-not">Aynı parçanın SmartES’e hiç gitmemiş açık CORE emri var; aynı iş iki kez sayılmasın diye alım duruyor. Emri kapatın ya da gerçekten ayrı bir işse aşağıdan açın.</p>
          <Tablo
            etiket="Alımı durduran CORE emirleri" kip="uyarlanir" satirlar={g.acikEmirler} satirAnahtari={(e) => e.id} bosMesaj="Emir yok."
            sutunlar={[
              { anahtar: 'no', baslik: 'Emir', sabit: 'sol', kirilmaz: true, hucre: (e) => <Link className="tc-sg-baglanti" to={`/uretim-emirleri/${String(e.id)}`}>{e.no}</Link> },
              { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', hucre: (e) => sayiMetni(e.adet) },
              { anahtar: 'durum', baslik: 'Durum', hucre: (e) => (e.durum === 'basladi' ? 'Başladı' : e.durum === 'planli' ? 'Planlı' : e.durum) },
              { anahtar: 'termin', baslik: 'Termin', hucre: (e) => (e.teslim === null ? null : zamanMetni(e.teslim)) },
            ]}
          />
          {yetkiler.al && g.yokSayildi === null && g.alinanEmir === null && (
            <>
              <IsaretKutusu etiket="Bu ayrı bir iş; yine de aç" checked={ayriIs} onChange={(o) => { ayriIsYaz(o.target.checked); }} />
              {ayriIs && (
                <CokSatir
                  etiket="Neden ayrı iş" rows={2} maxLength={500} value={ayriGerekce} onChange={(o) => { ayriGerekceYaz(o.target.value); }} required
                  ipucu={`En az ${String(AYRI_IS_GEREKCE_EN_AZ)} karakter; denetim kaydına ve açılan emrin açıklamasına yazılır. Öteki eksikler yine durdurur.`}
                />
              )}
            </>
          )}
        </div>
      )}
      {yetkiler.al && g.yokSayildi === null && g.alinanEmir === null && (
        <div className="tc-se-bagla">
          <Dugme
            tur="birincil" simge="download" yukleniyor={al.isPending} disabled={ayriEksik}
            onClick={() => { al.mutate({ grup: g.grup, elle: elleListe, malzemeId: alimKarti?.id ?? null, projeId, ...(coreAcik && ayriIs ? { ayriIs: { gerekce: ayriGerekce.trim() } } : {}) }); }}
          >
            {elleListe.length > 0 ? 'Elle bağla ve CORE’a al' : alimKarti !== null ? 'Seçilen kartla CORE’a al' : 'CORE’a al'}
          </Dugme>
          <span className="tc-sm-not">Eksik varsa emir açılmaz; nedeni burada güncellenir.</span>
        </div>
      )}
      {yetkiler.al && g.yokSayildi === null && g.alinanEmir === null && (
        <div className="tc-se-bagla">
          <Girdi etiket="Yok sayma gerekçesi" value={gerekce} maxLength={500} onChange={(o) => { gerekceYaz(o.target.value); }} />
          <Dugme simge="x" disabled={gerekce.trim() === ''} yukleniyor={karar.isPending} onClick={() => { karar.mutate({ grup: g.grup, tur: 'yok-say', gerekce: gerekce.trim() }); }}>Yok say</Dugme>
          <span className="tc-sm-not">Yok sayılan emir turda alınmaz; “Yok sayılan” süzgecinde durur, geri alınabilir.</span>
        </div>
      )}
      <Tablo etiket={`${g.grup} operasyonları ve rota adımları`} kip="uyarlanir" sutunlar={sutunlar} satirlar={g.satirlar} satirAnahtari={(s) => s.smartesId} bosMesaj="Satır yok." />
      {g.rota === null && g.kart !== null && g.alinanEmir === null && <Link className="tc-sg-baglanti" to="/recete-rota">Rotayı aç</Link>}
    </div>
  );
}

// 4556: Üretim Emirleri'nin "SmartES'te eksik" sekmesi (Logo'da eksik düzeni). SmartES'te açılıp CORE'a alınamayan iş emri grupları,
// neyin eksik olduğu ve ne yapılacağıyla. Eksik giderilince sonraki turda kendiliğinden alınır; "CORE'a al" hemen dener.
// 4583: Üretim Emirleri'nin öteki listeleri gibi ortak tablo düzeni (durum çipleri, sayaç, arama, sütun seçici ve süzgeci, CSV); sütunlar
// SmartES'ten okunan bilgilerden. 4597: arama, eksik çipleri, sayaç, sayfalama ve CSV bütün listededir (sunucu). Sütun süzgeci de
// bütün listededir (4616); süzgeçsiz sıralama açık sayfadadır, birden çok sayfa varken ekranda söylenir.
const IZGARA = 'smartes-eksik-emirler';
// Kümeyi sunucu belirler (ilk eksik; yok sayılan yalnız kendi çipinde); burada yalnız başlıklar.
const CIPLER: readonly { deger: string; baslik: string }[] = [
  { deger: '', baslik: 'Hepsi' }, { deger: 'sirada', baslik: 'Sırada' }, { deger: 'kart', baslik: 'Kart' }, { deger: 'rota', baslik: 'Rota ve operasyon' },
  { deger: 'core', baslik: 'CORE emri' }, { deger: 'diger', baslik: 'Diğer' }, { deger: 'yok-say', baslik: 'Yok sayılan' },
];
const ISO = (iso: string | null): number | null => (iso === null ? null : new Date(iso).getTime());
const yuzde = (n: number | null): string => (n === null ? YOK : `%${n.toLocaleString('tr-TR', { maximumFractionDigits: 0 })}`);
const liste = (d: readonly string[]): string | null => (d.length === 0 ? null : d.join(', '));
const SIRA_DEGERLERI = {
  adet: (g: Grup) => g.adet, uretilen: (g: Grup) => g.uretilen, ilerleme: (g: Grup) => g.ilerleme, termin: (g: Grup) => ISO(g.termin),
  tarih: (g: Grup) => ISO(g.isEmriTarihi), bitis: (g: Grup) => ISO(g.tahminiBitis), ilk: (g: Grup) => ISO(g.ilkGorulme), guncel: (g: Grup) => ISO(g.sonGuncelleme),
};

// Arama Üretim Emirleri'nin öteki listeleri gibi adreste tutulur (ara, araYaz üst ekrandan); verilmezse bileşen kendisi tutar.
export function SmartesEksikTablosu({ ara: disAra, araYaz: disAraYaz }: { ara?: string; araYaz?: (d: string) => void } = {}) {
  const [secili, seciliYaz] = useState<string | null>(null);
  const [cip, cipYaz] = useState('');
  const [sayfa, sayfaYaz] = useState(1);
  const [icAra, icAraYaz] = useState('');
  const ara = disAra ?? icAra;
  const araGecikmeli = useGecikmeli(ara.trim(), 300);
  const araDegistir = (d: string) => { sayfaYaz(1); (disAraYaz ?? icAraYaz)(d); };
  const [csvYukleniyor, csvYukleniyorYaz] = useState(false);
  const { bildir } = useBildirim();
  const sorgu = useSmartesEksik(sayfa, true, { ara: araGecikmeli, eksik: cip });
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const yetkiler = { kart: islemler.includes('malzemeler.yaz'), al: islemler.includes('uretim-emirleri.emir-ac') };
  const al = useCoreaAl(() => {});
  const veri = sorgu.data;
  const cokSayfa = veri !== undefined && veri.toplam > veri.sayfaBoyu;
  // 4616: sütun süzgeci birden çok sayfada bütün listeye uygulanır: süzgeç varken liste bir kez toplanır, istemcide süzülüp sayfalanır.
  // Yalnız açık sayfaya uygulansa öbür sayfadaki eşleşme öne gelmez, süzgeç çalışmıyor görünür.
  const [sutunSuzuluyor, sutunSuzuluyorYaz] = useState(false);
  const butunSorgu = useQuery({
    queryKey: [...anahtar(0, araGecikmeli, cip), 'butun'] as const,
    queryFn: () => butunListe(araGecikmeli, cip),
    enabled: sutunSuzuluyor && cokSayfa,
    retry: false,
  });
  const butun = sutunSuzuluyor && cokSayfa ? butunSorgu.data : undefined;
  const tum = butun ?? veri?.gruplar ?? [];
  const sutunlar: Sutun<Grup>[] = [
    { anahtar: 'no', baslik: 'SmartES emri', sabit: 'sol', kirilmaz: true, mono: true, hucre: (g) => g.grup },
    { anahtar: 'takip', baslik: 'Takip no', kes: true, bossaGizle: true, hucre: (g) => g.takipNo },
    { anahtar: 'stok', baslik: 'Stok kodu', mono: true, kirilmaz: true, kartta: true, hucre: (g) => g.stok },
    { anahtar: 'stokAdi', baslik: 'Stok adı', kes: true, bossaGizle: true, kartta: true, hucre: (g) => g.stokAdi },
    { anahtar: 'kart', baslik: 'CORE kartı', kes: true, hucre: (g) => (g.kart === null ? null : g.kart.kod) },
    { anahtar: 'smartesProje', baslik: 'SmartES projesi', mono: true, kirilmaz: true, bossaGizle: true, hucre: (g) => g.smartesProje },
    {
      anahtar: 'coreProje', baslik: 'CORE projesi', kes: true, bossaGizle: true, kartta: true, csv: (g) => g.coreProje?.kod ?? g.projeBilgisi ?? '',
      hucre: (g) => (g.coreProje !== null ? g.coreProje.kod : g.projeBilgisi === null ? null : <span className="tc-sm-not" title={g.projeBilgisi}>Eşleşmedi</span>),
    },
    { anahtar: 'op', baslik: 'Operasyonlar', kes: true, hucre: (g) => g.satirlar.map((s) => s.operasyon ?? '?').join(', ') },
    { anahtar: 'istasyon', baslik: 'İstasyon', kes: true, bossaGizle: true, hucre: (g) => liste(g.istasyonlar) },
    { anahtar: 'makine', baslik: 'Makine', kes: true, bossaGizle: true, hucre: (g) => liste(g.makineler) },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (g) => sayiMetni(g.adet) },
    { anahtar: 'uretilen', baslik: 'Üretilen', hizala: 'sag', kirilmaz: true, bossaGizle: true, hucre: (g) => (g.uretilen === null ? null : sayiMetni(g.uretilen)) },
    { anahtar: 'ilerleme', baslik: 'İlerleme', hizala: 'sag', kirilmaz: true, bossaGizle: true, kartta: true, hucre: (g) => (g.ilerleme === null ? null : yuzde(g.ilerleme)) },
    { anahtar: 'tarih', baslik: 'İş emri tarihi', kirilmaz: true, bossaGizle: true, hucre: (g) => (g.isEmriTarihi === null ? null : zamanMetni(g.isEmriTarihi)) },
    { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, bossaGizle: true, kartta: true, hucre: (g) => (g.termin === null ? null : zamanMetni(g.termin)) },
    { anahtar: 'bitis', baslik: 'Tahmini bitiş', kirilmaz: true, bossaGizle: true, hucre: (g) => (g.tahminiBitis === null ? null : zamanMetni(g.tahminiBitis)) },
    { anahtar: 'ilk', baslik: 'İlk görülme', kirilmaz: true, bossaGizle: true, hucre: (g) => (g.ilkGorulme === null ? null : zamanMetni(g.ilkGorulme)) },
    { anahtar: 'guncel', baslik: 'SmartES güncelleme', kirilmaz: true, bossaGizle: true, hucre: (g) => (g.sonGuncelleme === null ? null : zamanMetni(g.sonGuncelleme)) },
    { anahtar: 'eksik', baslik: 'Ne eksik', kartta: true, kartTamSatir: true, csv: (g) => g.eksikler.map((e) => eksikBilgisi(e).metin).join('; '), hucre: (g) => <NeEksik g={g} /> },
    { anahtar: 'yap', baslik: 'Ne yapılmalı', csv: false, hucre: (g) => <NeYapilmali g={g} ac={() => { seciliYaz(g.grup); }} yetkiler={yetkiler} /> },
    ...(yetkiler.al ? [{
      // Kartta düğme etiketin yanına sığmaz (277'de etiket bölünüyordu): tam satıra iner.
      anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const, kartTamSatir: true,
      hucre: (g: Grup) => (g.alinanEmir !== null ? <Link className="tc-sg-baglanti" to={`/uretim-emirleri/${String(g.alinanEmir.id)}`} onClick={(o) => { o.stopPropagation(); }}>Emri aç</Link>
        : g.yokSayildi !== null ? null : (
        <Dugme simge="download" yukleniyor={al.isPending && al.variables.grup === g.grup} disabled={al.isPending}
          onClick={(o) => { o.stopPropagation(); al.mutate({ grup: g.grup, elle: [] }); }}>CORE’a al</Dugme>
      )),
    }] : []),
  ];
  // Sayaç sunucunun süzülmüş toplamıdır; sütun süzgeci varsa açık sayfada kalan satır sayısı önde.
  const taban = veri?.toplam ?? 0;
  const izgara = useIzgaraListesi({ anahtar: IZGARA, sutunlar, satirlar: tum, siraDegeri: SIRA_DEGERLERI, degerListesi: true });
  useEffect(() => { sutunSuzuluyorYaz(izgara.suzuluyor); }, [izgara.suzuluyor]);
  const gorunen = butun === undefined ? izgara.satirlar : izgara.satirlar.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU);
  const suzuluyor = izgara.suzuluyor || ara.trim() !== '' || cip !== '';
  const hepsiniTemizle = () => { izgara.suzgeciTemizle(); araDegistir(''); cipYaz(''); };
  const cipler = (
    <div className="tc-tablo-cipler" role="group" aria-label="Eksiğe göre süz">
      {CIPLER.map((c) => {
        const n = veri?.kumeler.find((k) => k.deger === c.deger)?.sayi ?? 0;
        return (c.deger === '' || n > 0 || cip === c.deger) && (
          <Dugme key={c.deger} aria-pressed={cip === c.deger} onClick={() => { cipYaz(c.deger); sayfaYaz(1); }}>{`${c.baslik} ${String(n)}`}</Dugme>
        );
      })}
    </div>
  );
  // 4597: CSV bütün süzülmüş listedir (arama ve çip); sayfalar sunucudan sırayla toplanır, sütun süzgeci uygulanmaz.
  const csvAl = async () => {
    csvYukleniyorYaz(true);
    try {
      const { basliklar, satirlar } = tabloCsvSatirlari(sutunlar, await butunListe(araGecikmeli, cip));
      csvIndir('smartes-eksik-emirler', basliklar, satirlar);
    } catch (h) {
      bildir('hata', hataIletisi(h, 'CSV alınamadı'));
    } finally {
      csvYukleniyorYaz(false);
    }
  };
  const g = secili === null ? null : (tum.find((x) => x.grup === secili) ?? null);
  return (
    <>
      <p className="tc-ayna-not tc-se-not">SmartES’ten gelen ama CORE’a alınamayan iş emirleri. Eksik giderilince sonraki turda kendiliğinden alınır; “CORE’a al” hemen dener. Alınmış emirde kalan sayım farkı da burada; emirde elle kapatılır.</p>
      {sorgu.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'SmartES satırları alınamadı')} yenile={() => { void sorgu.refetch(); }} />
        : (
          <div className="tc-se-liste">
          <Tablo
            etiket="SmartES’ten gelen, CORE’a alınamayan iş emirleri" kip="kayit" sutunlar={sutunlar} satirlar={gorunen}
            satirAnahtari={(x) => x.grup} mesgul={sorgu.isPending || sorgu.isPlaceholderData || (sutunSuzuluyor && cokSayfa && butunSorgu.isFetching)}
            satirSec={(x) => { seciliYaz(x.grup); }}
            bosMesaj={sorgu.isPending ? 'Yükleniyor' : suzuluyor ? 'Süzgeçle eşleşen SmartES emri yok' : 'SmartES’te eksik iş emri yok.'}
            bosEylem={suzuluyor ? <Dugme simge="x" onClick={hepsiniTemizle}>Süzgeci temizle</Dugme> : undefined}
            siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
            arac={{
              sol: (
                <>
                  {cipler}
                  <span className="tc-emir-sayac" role="status">{izgara.suzuluyor ? `${String(izgara.satirlar.length)} / ${String(taban)} SmartES emri` : `${String(taban)} SmartES emri`}</span>
                  {cokSayfa && butun === undefined && <span className="tc-ayna-not">Sıralama yalnız bu sayfada; arama, çipler ve sütun süzgeci bütün listede.</span>}
                </>
              ),
              sag: (
                <Dugme simge="download" yukleniyor={csvYukleniyor} disabled={csvYukleniyor || taban === 0} onClick={() => { void csvAl(); }}>CSV</Dugme>
              ),
              gorunum: izgara.gorunum,
              arama: { deger: ara, degistir: araDegistir, etiket: 'SmartES emirlerinde ara', yerTutucu: 'Emir, takip, stok, operasyon, makine' },
            }}
            {...(butun !== undefined
              ? { sayfalama: { sayfa, sayfaBoyu: SAYFA_BOYU, toplam: izgara.satirlar.length, degistir: sayfaYaz } }
              : veri !== undefined && cokSayfa ? { sayfalama: { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam, degistir: sayfaYaz } } : {})}
          />
          </div>
        )}
      <Pencere acik={g !== null} kapat={() => { seciliYaz(null); }} baslik={g === null ? 'SmartES' : `SmartES · ${g.grup}`} tur="yan" genis>
        {g !== null && <GrupAyrintisi key={g.grup} g={g} yetkiler={yetkiler} kapat={() => { seciliYaz(null); }} />}
      </Pencere>
    </>
  );
}
