import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { EksikEmirAlCevabi, EksikEmirlerCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { DurumKutusu, Dugme, MalzemeSecici, Pencere, Rozet, Secim, Tablo, useBildirim, type SeciliKayit, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { YOK, sayiMetni, zamanMetni } from './gosterim.ts';
import './smartes.css';

type Grup = EksikEmirlerCevabi['gruplar'][number];
type Satir = Grup['satirlar'][number];
// Sunucunun varsayılan sayfa boyu; istemci zod taşıyan sözleşmeden değer almaz.
const SAYFA_BOYU = 25;
const anahtar = (sayfa: number) => ['smartes', 'eksik-emirler', sayfa] as const;

// Eksik kodu sunucunun alım kuralındandır (ALIM_EKSIKLERI); metin, yapılacak iş ve gidilecek yer burada. ":" sonrası sunucunun iletisi.
type Yapilacak = { metin: string; yol?: string; eylem?: 'karta-bagla' | 'elle-bagla' };
const EKSIK: Record<string, { metin: string; yap: Yapilacak }> = {
  'stok-yok': { metin: 'SmartES satırında stok kodu yok', yap: { metin: 'SmartES’te stok kodunu girin' } },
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
};
export function eksikBilgisi(kod: string): { metin: string; yap: Yapilacak } {
  const [ana = kod, ...ek] = kod.split(':');
  const e = EKSIK[ana] ?? { metin: ana, yap: { metin: '' } };
  return ek.length === 0 ? e : { ...e, metin: `${e.metin}: ${ek.join(':').trim()}` };
}

// Sekmedeki sayı: senkron açıkken bekleyen grup sayısı; kapalıyken ya da yetki yokken sekme gösterilmez (null).
export function smartesEksikSayisi(d: EksikEmirlerCevabi | undefined): number | null {
  return d === undefined || d.durum === 'kapali' ? null : d.toplam;
}
export function useSmartesEksik(sayfa = 1, etkin = true) {
  return useQuery({
    queryKey: anahtar(sayfa),
    queryFn: () => api.get<EksikEmirlerCevabi>(`/smartes/eksik-emirler?sayfa=${String(sayfa)}&sayfaBoyu=${String(SAYFA_BOYU)}`),
    enabled: etkin,
    retry: false,
  });
}

function useCoreaAl(bitti: () => void) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    mutationFn: (g: { grup: string; elle: { smartesId: number; opNo: number }[] }) => api.post<EksikEmirAlCevabi>(
      `/smartes/eksik-emirler/${encodeURIComponent(g.grup)}/al`, { elle: g.elle }, { istekKimligi: yeniIstekKimligi() }),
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

function NeEksik({ g }: { g: Grup }) {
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
  const al = useCoreaAl(kapat);
  const bagla = useMutation({
    mutationFn: (malzemeId: number) => api.post<{ smartesKodu: string }>(`/smartes/eksik-emirler/${encodeURIComponent(g.grup)}/karta-bagla`, { malzemeId }, { istekKimligi: yeniIstekKimligi() }),
    onSuccess: (r) => { bildir('tamam', `${r.smartesKodu} karta bağlandı.`); kartYaz(null); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Karta bağlanamadı')); },
    onSettled: () => istemci.invalidateQueries({ queryKey: ['smartes', 'eksik-emirler'] }),
  });
  const kartEksik = g.eksikler.some((e) => e === 'kart-yok' || e === 'kart-ad');
  const rota = (g.rota ?? []).filter((a) => !a.sayimsiz);
  const opAdi = (opNo: number | null) => {
    if (opNo === null) return null;
    const a = (g.rota ?? []).find((x) => x.opNo === opNo);
    return a === undefined ? `OP ${String(opNo)}` : `OP ${String(opNo)} ${a.ad}`;
  };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'op', baslik: 'SmartES operasyonu', sabit: 'sol', kartTamSatir: true, hucre: (s) => <span className="tc-gd-yigin"><span className="mono">{s.operasyon ?? YOK}</span><span className="tc-sm-not">{s.no}</span></span> },
    {
      anahtar: 'adim', baslik: 'CORE rota adımı', kartTamSatir: true, hucre: (s) => {
        if (s.opNo !== null && elle[s.smartesId] === undefined) return <span>{opAdi(s.opNo)}</span>;
        if (!yetkiler.al || rota.length === 0) return <Rozet ton="hata">Bağlanamadı</Rozet>;
        return (
          <Secim
            etiket={`${s.operasyon ?? s.no} için rota adımı`} bosSecenek="Kuralla" value={elle[s.smartesId] === undefined ? '' : String(elle[s.smartesId])}
            secenekler={rota.map((a) => ({ deger: String(a.opNo), baslik: `OP ${String(a.opNo)} ${a.ad}` }))}
            onChange={(o) => { const d = o.target.value; elleYaz((e) => { const y = { ...e }; if (d === '') delete y[s.smartesId]; else y[s.smartesId] = Number(d); return y; }); }}
          />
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
        <div><dt>Stok</dt><dd>{`${g.stok ?? YOK}${g.stokAdi === null ? '' : ` - ${g.stokAdi}`}`}</dd></div>
        <div><dt>CORE kartı</dt><dd>{g.kart === null ? 'Bağlı değil' : `${g.kart.kod}${g.kart.ad === null ? '' : ` - ${g.kart.ad}`}`}</dd></div>
        <div><dt>Adet · termin</dt><dd>{`${sayiMetni(g.adet)} · ${g.termin === null ? YOK : zamanMetni(g.termin)}`}</dd></div>
      </dl>
      {kartEksik && (yetkiler.kart ? (
        <div className="tc-se-bagla">
          <MalzemeSecici etiket="Bağlanacak kart" deger={kart} sec={(k) => { kartYaz(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad }); }} />
          <Dugme tur="birincil" simge="route" disabled={kart === null} yukleniyor={bagla.isPending} onClick={() => { if (kart !== null) bagla.mutate(kart.id); }}>Karta bağla</Dugme>
          <Link className="tc-sg-baglanti" to="/malzemeler/yeni">Yeni kart aç</Link>
        </div>
      ) : <p className="tc-sm-not">Kartı bağlamak malzeme kartı yazma yetkisi ister.</p>)}
      {yetkiler.al && (
        <div className="tc-se-bagla">
          <Dugme tur="birincil" simge="download" yukleniyor={al.isPending} onClick={() => { al.mutate({ grup: g.grup, elle: elleListe }); }}>
            {elleListe.length > 0 ? 'Elle bağla ve CORE’a al' : 'CORE’a al'}
          </Dugme>
          <span className="tc-sm-not">Eksik varsa emir açılmaz; nedeni burada güncellenir.</span>
        </div>
      )}
      <Tablo etiket={`${g.grup} operasyonları ve rota adımları`} kip="uyarlanir" sutunlar={sutunlar} satirlar={g.satirlar} satirAnahtari={(s) => s.smartesId} bosMesaj="Satır yok." />
      {g.rota === null && g.kart !== null && <Link className="tc-sg-baglanti" to="/recete-rota">Rotayı aç</Link>}
    </div>
  );
}

// 4556: Üretim Emirleri'nin "SmartES'te eksik" sekmesi (Logo'da eksik düzeni). SmartES'te açılıp CORE'a alınamayan iş emri grupları,
// neyin eksik olduğu ve ne yapılacağıyla. Eksik giderilince sonraki turda kendiliğinden alınır; "CORE'a al" hemen dener.
export function SmartesEksikTablosu() {
  const [sayfa, sayfaYaz] = useState(1);
  const [secili, seciliYaz] = useState<string | null>(null);
  const liste = useSmartesEksik(sayfa);
  const islemler = (useOturum().data?.islemler ?? []) as readonly string[];
  const yetkiler = { kart: islemler.includes('malzemeler.yaz'), al: islemler.includes('uretim-emirleri.emir-ac') };
  const al = useCoreaAl(() => {});
  const veri = liste.data;
  const sutunlar: Sutun<Grup>[] = [
    { anahtar: 'no', baslik: 'SmartES emri', sabit: 'sol', kirilmaz: true, mono: true, hucre: (g) => <span className="tc-gd-yigin"><span>{g.satirlar[0]?.no ?? g.grup}</span><span className="tc-sm-not">{`takip ${g.grup}`}</span></span> },
    { anahtar: 'stok', baslik: 'Stok', kes: true, hucre: (g) => `${g.stok ?? YOK}${g.stokAdi === null ? '' : ` - ${g.stokAdi}`}` },
    { anahtar: 'op', baslik: 'Operasyonlar', kes: true, hucre: (g) => g.satirlar.map((s) => s.operasyon ?? '?').join(', ') },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', kirilmaz: true, hucre: (g) => sayiMetni(g.adet) },
    { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, bossaGizle: true, hucre: (g) => (g.termin === null ? null : zamanMetni(g.termin)) },
    { anahtar: 'eksik', baslik: 'Ne eksik', kes: true, csv: (g) => g.eksikler.map((e) => eksikBilgisi(e).metin).join('; '), hucre: (g) => <NeEksik g={g} /> },
    { anahtar: 'yap', baslik: 'Ne yapılmalı', csv: false, hucre: (g) => <NeYapilmali g={g} ac={() => { seciliYaz(g.grup); }} yetkiler={yetkiler} /> },
    ...(yetkiler.al ? [{
      anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const,
      hucre: (g: Grup) => (
        <Dugme simge="download" yukleniyor={al.isPending && al.variables.grup === g.grup} disabled={al.isPending}
          onClick={(o) => { o.stopPropagation(); al.mutate({ grup: g.grup, elle: [] }); }}>CORE’a al</Dugme>
      ),
    }] : []),
  ];
  const g = secili === null ? null : (veri?.gruplar.find((x) => x.grup === secili) ?? null);
  return (
    <>
      <p className="tc-ayna-not">SmartES’ten gelen ama CORE’a alınamayan iş emirleri. Eksik giderilince sonraki turda kendiliğinden alınır; “CORE’a al” hemen dener.</p>
      {liste.isError
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'SmartES satırları alınamadı')} yenile={() => { void liste.refetch(); }} />
        : (
          <Tablo
            etiket="SmartES’ten gelen, CORE’a alınamayan iş emirleri" kip="uyarlanir" sutunlar={sutunlar} satirlar={veri?.gruplar ?? []}
            satirAnahtari={(x) => x.grup} satirSec={(x) => { seciliYaz(x.grup); }} mesgul={liste.isPending}
            bosMesaj={liste.isPending ? 'Yükleniyor' : 'SmartES’te eksik iş emri yok.'}
            {...(veri !== undefined && veri.toplam > veri.sayfaBoyu ? { sayfalama: { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam, degistir: sayfaYaz } } : {})}
          />
        )}
      <Pencere acik={g !== null} kapat={() => { seciliYaz(null); }} baslik={g === null ? 'SmartES' : `SmartES · ${g.grup}`} tur="yan" genis>
        {g !== null && <GrupAyrintisi key={g.grup} g={g} yetkiler={yetkiler} kapat={() => { seciliYaz(null); }} />}
      </Pencere>
    </>
  );
}
