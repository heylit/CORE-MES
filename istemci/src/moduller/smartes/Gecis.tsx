import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GecisCevabi, HareketYenidenDeneCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { kaynakMetni, type SmartesUretimKaynagi } from '#paylasilan/sozlesme/uretim-kaynagi-sabitleri.ts';
import { Bant, Dugme, DurumKutusu, Kart, Rozet, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { YOK, zamanMetni } from './gosterim.ts';
import './smartes.css';

type IstasyonSatiri = GecisCevabi['satirlar'][number];
type MakineSatiri = IstasyonSatiri['makineler'][number];
// Tabloda istasyon satırı ve altında makineleri; makine satırı istasyonuna bağlıdır.
type Satir = { tur: 'istasyon'; istasyon: IstasyonSatiri } | { tur: 'makine'; istasyon: IstasyonSatiri; makine: MakineSatiri };
const KAYNAK_ADI: Record<SmartesUretimKaynagi, string> = { smartes: 'SmartES', terminal: 'Terminal', ikisi: 'Terminal + SmartES', yok: 'Yalnız elle' };
const HAREKET_ADI: Record<string, string> = {
  ayar: 'Hazırlık başladı', baslat: 'Üretim başladı', duraklat: 'Duraklatıldı', devam: 'Devam etti', durdur: 'Duruş', bitir: 'Bitti',
};
const anahtar = (s: Satir): string => (s.tur === 'istasyon' ? `i${s.istasyon.istasyonId}` : `m${s.makine.id}`);
const saat = (z: string): string => zamanMetni(z);

// 4219 D1: sayımı gerçekte kim yazar. "SmartES: sayım aktarımı" kapalıyken SmartES seçili makinede de sayım terminaldedir
// (sunucu terminali engellemez, SmartES aktarmaz); yalnız elle ('yok') seçimi anahtardan bağımsız bağlar (4248 K2-3).
export const sayimSahibi = (etkin: SmartesUretimKaynagi, aktarimAcik: boolean): { kaynak: SmartesUretimKaynagi; aktarimKapali: boolean } => ({
  kaynak: aktarimAcik || etkin === 'yok' ? etkin : 'terminal', aktarimKapali: (etkin === 'smartes' || etkin === 'ikisi') && !aktarimAcik,
});

function SahipHucresi({ etkin, aktarimAcik }: { etkin: SmartesUretimKaynagi; aktarimAcik: boolean }) {
  const s = sayimSahibi(etkin, aktarimAcik);
  return <span className="tc-gecis-kaynak"><KaynakRozeti kaynak={s.kaynak} />{s.aktarimKapali && <span className="tc-sm-not">aktarım kapalı</span>}</span>;
}

function KaynakRozeti({ kaynak, elle }: { kaynak: SmartesUretimKaynagi; elle?: boolean }) {
  return <Rozet ton={kaynak === 'smartes' || kaynak === 'ikisi' ? 'bilgi' : 'pasif'}>{elle === undefined ? KAYNAK_ADI[kaynak] : kaynakMetni(kaynak, elle)}</Rozet>;
}

export function Gecis() {
  const oturum = useOturum();
  const yazabilir = oturum.data?.islemler.includes('ayarlar.yaz') === true;
  const qc = useQueryClient();
  const { bildir } = useBildirim();
  const veri = useQuery({ queryKey: anahtarlar.gecis, queryFn: () => api.get<GecisCevabi>('/smartes/gecis') });
  const yeniden = useMutation({
    mutationFn: () => api.post<HareketYenidenDeneCevabi>('/smartes/hareketler/yeniden-dene', {}),
    onSuccess: (c) => {
      bildir(c.hatali === 0 ? 'tamam' : 'hata', `${c.yazilan} hareket yazıldı; ${c.hatali} hareket yine yazılamadı, ${c.bekleyen} kişi eşlemesi bekliyor.`);
      void qc.invalidateQueries({ queryKey: anahtarlar.kok });
    },
    onError: (e) => { bildir('hata', hataIletisi(e, 'Yeniden denenemedi')); },
  });
  const satirlar: Satir[] = (veri.data?.satirlar ?? []).flatMap((i) => [
    { tur: 'istasyon' as const, istasyon: i }, ...i.makineler.map((m) => ({ tur: 'makine' as const, istasyon: i, makine: m })),
  ]);
  const izleme = (s: Satir) => (s.tur === 'makine' && s.makine.etkin === 'smartes' ? s.makine : null);
  const sutunlar: readonly Sutun<Satir>[] = [
    {
      anahtar: 'ad', baslik: 'İstasyon / makine', kirilmaz: true, sabit: 'sol',
      hucre: (s) => (s.tur === 'istasyon' ? <strong>{s.istasyon.kod}</strong> : <span className="tc-sm-kod">{`↳ ${s.makine.kod}`}</span>),
      csv: (s) => (s.tur === 'istasyon' ? s.istasyon.kod : s.makine.kod),
    },
    {
      anahtar: 'kaynak', baslik: 'Üretim kaynağı', kartta: true, kartTamSatir: true,
      hucre: (s) => (s.tur === 'istasyon' ? <KaynakRozeti kaynak={s.istasyon.kaynak} elle={s.istasyon.elle} /> : (
        <span className="tc-gecis-kaynak"><KaynakRozeti kaynak={s.makine.etkin} elle={s.makine.etkinElle} />{s.makine.secim === null && <span className="tc-sm-not">istasyona uyar</span>}</span>
      )),
      csv: (s) => (s.tur === 'istasyon' ? kaynakMetni(s.istasyon.kaynak, s.istasyon.elle) : kaynakMetni(s.makine.etkin, s.makine.etkinElle)),
    },
    {
      anahtar: 'sahip', baslik: 'Etkin sayım sahibi', kartta: true, kartTamSatir: true,
      hucre: (s) => <SahipHucresi etkin={s.tur === 'istasyon' ? s.istasyon.kaynak : s.makine.etkin} aktarimAcik={veri.data?.aktarimAcik ?? false} />,
      csv: (s) => {
        const k = sayimSahibi(s.tur === 'istasyon' ? s.istasyon.kaynak : s.makine.etkin, veri.data?.aktarimAcik ?? false);
        return `${KAYNAK_ADI[k.kaynak]}${k.aktarimKapali ? ' (aktarım kapalı)' : ''}`;
      },
    },
    { anahtar: 'gecerli', baslik: 'Geçerli', kirilmaz: true, hucre: (s) => zamanMetni(s.tur === 'istasyon' ? s.istasyon.gecerlilik : s.makine.gecerlilik) },
    {
      anahtar: 'hareket', baslik: 'Son hareket',
      hucre: (s) => {
        const m = izleme(s);
        if (m === null) return s.tur === 'makine' ? <span className="tc-sm-not">{s.makine.smartesKodu === null ? 'SmartES makine eşlemesi yok' : 'Terminalden üretiyor'}</span> : null;
        return m.sonHareket === null ? YOK : `${saat(m.sonHareket.zaman)} ${HAREKET_ADI[m.sonHareket.tur] ?? m.sonHareket.tur}`;
      },
    },
    { anahtar: 'sayim', baslik: 'Son sayım', hucre: (s) => { const m = izleme(s); return m?.sonSayim ? `${saat(m.sonSayim.zaman)} · ${m.sonSayim.adet > 0 ? '+' : ''}${m.sonSayim.adet}` : (m ? YOK : null); } },
    { anahtar: 'hurda', baslik: 'Son hurda', hucre: (s) => { const m = izleme(s); return m?.sonHurda ? `${saat(m.sonHurda.zaman)} · ${m.sonHurda.adet}` : (m ? YOK : null); } },
    { anahtar: 'durus', baslik: 'Son duruş', hucre: (s) => { const m = izleme(s); return m?.sonDurus ? `${saat(m.sonDurus.zaman)} ${m.sonDurus.ad ?? ''}` : (m ? YOK : null); } },
    {
      anahtar: 'bekleyen', baslik: 'Bekleyen', kartta: true, kartTamSatir: true,
      hucre: (s) => {
        const m = izleme(s);
        if (m === null) return null;
        return (
          <span className="tc-ob-eylem">
            {m.bekleyenOnay > 0 && <Rozet ton="uyari">{`${m.bekleyenOnay} sayım`}</Rozet>}
            {m.kisiBekleyen > 0 && <Rozet ton="uyari">{`${m.kisiBekleyen} kişi eşlemesi`}</Rozet>}
            {m.hataliHareket > 0 && <Rozet ton="hata">{`${m.hataliHareket} yazılamadı`}</Rozet>}
          </span>
        );
      },
    },
  ];
  const d = veri.data;
  return (
    <>
      <Kart baslik="Geçiş">
        <div className="tc-smartes">
          <p className="tc-smartes-aciklama">
            Üretim kaynağı makine başına seçilir; seçilmemiş makine istasyonuna uyar. SmartES’ten üreten makinede başlat, duruş, sayım ve hurda SmartES’ten gelir,
            terminalde bu düğmeler kapalıdır. Terminal + SmartES seçili makinede bir çalışmanın sayımı tek kaynaktan gelir.
            Kaynak İstasyonlar sayfasında, istasyon ya da makine formundan değişir.
          </p>
          <Link className="tc-sg-baglanti" to="/istasyonlar">Kaynağı İstasyonlar'da değiştir</Link>
          {veri.isPending && <DurumKutusu durum="yukleniyor" />}
          {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Geçiş tablosu alınamadı')} yenile={() => { void veri.refetch(); }} />}
          {d && (
            <>
              {!d.aktarimAcik && (
                <Bant
                  ton="uyari" rol="note"
                  eylem={yazabilir ? <Link className="tc-sg-baglanti" to="/ayarlar?bolum=smartes&konu=smartes-genel">Aktarımı aç (Sistem Ayarları › SmartES)</Link> : undefined}
                >
                  “SmartES: sayım aktarımı” ayarı kapalı: SmartES’ten hiçbir şey aktarılmaz; SmartES seçili makinelerde sayım Terminal’dendir.
                  Yalnız elle ve Elle kapalı seçimleri yine geçerlidir. Ayar kendiliğinden açılmaz.
                </Bant>
              )}
              <ul className="tc-gecis-ozet">
                <li><span className="tc-sm-not">SmartES’ten üreten makine</span><strong>{d.smartesMakine}</strong></li>
                <li>
                  <span className="tc-sm-not">Bekleyen ve yazılamayan sayım</span>
                  <strong>{d.bekleyenOnay.saglam + d.bekleyenOnay.hurda + d.bekleyenOnay.duzeltme + d.bekleyenOnay.hatali}</strong>
                  <span className="tc-sm-not">{`${d.bekleyenOnay.saglam} sağlam, ${d.bekleyenOnay.hurda} hurda, ${d.bekleyenOnay.duzeltme} düzeltme, ${d.bekleyenOnay.hatali} hatalı`}</span>
                </li>
                <li><span className="tc-sm-not">Eşlenmemiş neden</span><strong>{d.eslenmemisDurus + d.eslenmemisFire}</strong><span className="tc-sm-not">{`duruş ${d.eslenmemisDurus}, fire ${d.eslenmemisFire}`}</span></li>
                <li><span className="tc-sm-not">Eşlenmemiş kullanıcı</span><strong>{d.eslenmemisKullanici}</strong><span className="tc-sm-not">{`${d.kisiBekleyenHareket} hareket bekliyor`}</span></li>
              </ul>
              {/* Dokuz sütunlu izleme: geniş ekranda tablo kayar, telefonda kayıt kartı. */}
              <Tablo etiket="Üretim kaynağı geçişi" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={anahtar}
                bosMesaj="SmartES’e eşlenmiş istasyon ya da makine yok." />
              {yazabilir && satirlar.some((s) => izleme(s)?.hataliHareket) && (
                <Dugme simge="play" yukleniyor={yeniden.isPending} onClick={() => { yeniden.mutate(); }}>Yazılamayan hareketleri yeniden dene</Dugme>
              )}
            </>
          )}
        </div>
      </Kart>
    </>
  );
}
