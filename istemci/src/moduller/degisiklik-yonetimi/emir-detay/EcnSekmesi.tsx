import type { EmirCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import {
  ECN_BOLUM_ADLARI, ECN_BOLUM_ISLEMLERI, ECN_TEYIT_HALI_ADLARI, KARAR_HEDEFI_ADLARI, type EcnBolumu,
} from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { Dugme, Kart, Rozet, Tablo, useBildirim, type Sutun } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { tarihMetni, zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { gecerlilikMetni } from './emir-adimlari.ts';
import { useEmirKomutu } from './emir-veri.ts';

type Teyit = NonNullable<EmirCevabi['ecn']>['teyitler'][number];

// 3832: yayınlanan değişikliğin bölümlere bildirimi. Her bölüm önce okudum, sonra uyguladım der; düğmeyi yalnız o bölümün işlemi
// olan görür, öteki kim vereceğini okur. Verilen teyit geri alınmaz.
export function EcnSekmesi({ emir }: { emir: EmirCevabi }) {
  if (emir.ecn === null) {
    return (
      <Kart baslik="Değişiklik bildirimi (ECN)" simge="bell">
        <p className="dy-not">ECN yayında açılır; yayınlanmamış değişikliğin bildirimi yoktur.</p>
      </Kart>
    );
  }
  const ecn = emir.ecn;
  const uygulanan = ecn.teyitler.filter((t) => t.hal === 'uygulandi').length;
  const degisen = emir.kalemler.map((k) => `${k.malzeme.kod ?? `Malzeme ${k.malzeme.malzemeId}`}: ${k.ozet || 'özet yok'}`);
  const hedefler = [...new Set(emir.kararlar.map((k) => k.hedef))].map((h) => `${emir.kararlar.filter((k) => k.hedef === h).length} ${KARAR_HEDEFI_ADLARI[h].toLocaleLowerCase('tr')}`);
  return (
    <Kart baslik={ecn.no} simge="bell" baslikEki={<Rozet ton={uygulanan === ecn.teyitler.length ? 'tamam' : 'uyari'}>{`${uygulanan}/${ecn.teyitler.length} uygulandı`}</Rozet>}>
      <dl className="dy-ecn-kunye">
        <div><dt>Ne değişti</dt><dd>{degisen.length === 0 ? '—' : degisen.join('; ')}</dd></div>
        <div><dt>Geçerlilik</dt><dd>{gecerlilikMetni(emir, tarihMetni)}</dd></div>
        <div><dt>Etkilenen</dt><dd>{hedefler.length === 0 ? 'Karar satırı yok' : hedefler.join(', ')}</dd></div>
      </dl>
      <EcnTablosu emir={emir} teyitler={ecn.teyitler} />
      <p className="dy-not dy-silik">Teyidi yalnız o bölümün yetkilisi verir. Verilen teyit geri alınmaz; düzeltme açıklamayla yeni değişiklik talebidir.</p>
    </Kart>
  );
}

function kisiMetni(t: Teyit): string {
  const k = t.uygulayan ?? t.okuyan;
  return k === null ? '—' : `${k.kisiAdi ?? 'Bilinmeyen kişi'}, ${zamanMetni(k.zaman)}`;
}

function EcnTablosu({ emir, teyitler }: { emir: EmirCevabi; teyitler: readonly Teyit[] }) {
  const yetki = useYetki();
  // Teyit hücresi yalnız verilecek teyit varken dolar; boş hücre kartta satır çizmez (emir-detay.css).
  const eylem = (t: Teyit) => {
    if (t.hal === 'uygulandi' || emir.durum === 'kapandi') return null;
    if (!yetki.var(ECN_BOLUM_ISLEMLERI[t.bolum])) return <span className="dy-silik">{`Bu bölümün teyidini ${ECN_BOLUM_ADLARI[t.bolum]} verir.`}</span>;
    return <TeyitDugmesi emir={emir} teyit={t} />;
  };
  const sutunlar: Sutun<Teyit>[] = [
    { anahtar: 'bolum', baslik: 'Bölüm', hucre: (t) => ECN_BOLUM_ADLARI[t.bolum] },
    {
      anahtar: 'durum', baslik: 'Durum', kirilmaz: true, csv: (t) => ECN_TEYIT_HALI_ADLARI[t.hal],
      hucre: (t) => <Rozet ton={t.hal === 'uygulandi' ? 'tamam' : t.hal === 'okundu' ? 'bilgi' : 'uyari'}>{ECN_TEYIT_HALI_ADLARI[t.hal]}</Rozet>,
    },
    { anahtar: 'kisi', baslik: 'Kişi', kartta: true, kirilmaz: true, hucre: kisiMetni },
    { anahtar: 'aciklama', baslik: 'Not', kartta: true, bossaGizle: true, hucre: (t) => t.aciklama ?? '' },
    { anahtar: 'eylem', baslik: 'Teyit', kartta: true, kartTamSatir: true, bossaGizle: true, csv: false, hucre: eylem },
  ];
  // Uyarlanır: sığmayan genişlikte kart kipine geçer (kişi ve zaman kırılmaz, 768'de sığmaz); teyit düğmesi ekran dışında kalmaz.
  return (
    <div className="dy-ecn-tablo">
      <Tablo etiket="ECN bölüm teyitleri" sutunlar={sutunlar} satirlar={teyitler} satirAnahtari={(t) => t.bolum} />
    </div>
  );
}

function TeyitDugmesi({ emir, teyit }: { emir: EmirCevabi; teyit: Teyit }) {
  const { bildir } = useBildirim();
  const komut = useEmirKomutu(emir.id, 'ecnTeyit');
  const bolum: EcnBolumu = teyit.bolum;
  const ad = ECN_BOLUM_ADLARI[bolum];
  const adim = teyit.hal === 'bekliyor' ? 'okudum' : 'uyguladim';
  return (
    <Dugme tur="ikincil" simge={adim === 'okudum' ? 'eye' : 'check'} yukleniyor={komut.isPending}
      onClick={() => komut.mutate({ bolum, adim }, {
        onSuccess: () => bildir('tamam', `${ad}: ${adim === 'okudum' ? 'okudum' : 'uyguladım'} teyidi kaydedildi.`),
        onError: (h) => bildir('hata', hataIletisi(h, 'Teyit kaydedilemedi.')),
      })}>
      {adim === 'okudum' ? 'Okudum' : 'Uyguladım'}
    </Dugme>
  );
}
