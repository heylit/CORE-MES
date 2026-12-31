import { DurumKutusu, Dugme, Rozet, SayfaBasligi, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { uretimEmriKimligi } from '../../studyo/kurallar.ts';
import { trd, YOK } from '../bicim.ts';
import { Ekler } from '../Ekler.tsx';
import { KayitListesi } from '../KayitListesi.tsx';
import type { EkranOzellikleri } from '../sekmeler.ts';
import type { Emir } from '../tipler.ts';
import { emirAranan, emirBaglari, emirSirasi, retSayisi } from './hesap.ts';
import { durumTonu, Izlenebilirlik } from './Izlenebilirlik.tsx';

type Ortak = Pick<EkranOzellikleri, 'veri' | 'git'>;

// Satın alma ve müşteri siparişi: üretimi olmadığı için operasyonu, planı ve ölçümü yoktur; yalnız bağlı kayıtları görünür.
export function SiparisSayfasi({ veri, yetki, emir, geri, git }: Ortak & Pick<EkranOzellikleri, 'yetki'> & { emir: Emir; geri: () => void }) {
  const sup = emir.tedarikci ? veri.sup.find((s) => s._id === emir.tedarikci) : undefined;
  const alt = [
    `Parça ${emir.parcaNo ?? ''} ${emir.parcaAdi ?? ''}`.trim(),
    `miktar ${emir.miktar ?? YOK}`,
    `termin ${trd(emir.termin)}`,
    sup ? sup.ad : emir.musteri ? '' : emir.firmaAd ?? '',
    emir.musteri ?? '',
  ].filter(Boolean).join(' | ');
  return (
    <div className="tc-km2-emir">
      <SayfaBasligi
        baslik={`${emir.no ?? ''} ${emir.tip ?? ''}`.trim()} simge="clipboard-check" geri={{ etiket: 'Siparişler', yap: geri }}
        alt={<>{alt} <Rozet ton={durumTonu(emir.durum)}>{emir.durum ?? YOK}</Rozet></>}
        birincil={yetki.yaz ? {
          etiket: 'Lot kabul', simge: 'plus',
          yap: () => { git('lot-kabul', { ac: 'yeni', on: { parcaNo: emir.parcaNo ?? '', parcaAdi: emir.parcaAdi ?? '', tedarikci: emir.tedarikci ?? '', emir: emir.no ?? '' } }); },
        } : undefined}
      />
      <p className="tc-km2-emir-parca">
        {emir.parcaNo && <Dugme simge="box" onClick={() => { git('parcalar', { parca: emir.parcaNo }); }}>Parça {emir.parcaNo}</Dugme>}
        {/* 4060: form bu siparişle açılır; parça ve ilgili alanlar ondan dolar. */}
        {yetki.yaz && emir.no && (
          <>
            <Dugme simge="check" onClick={() => { git('kayitlar', { ac: 'yeni', on: { tur: 'muayene', emir: emir.no } }); }}>Muayene başlat</Dugme>
            <Dugme simge="alert" onClick={() => { git('uygunsuzluklar', { ac: 'yeni', on: { emir: emir.no } }); }}>Uygunsuzluk bildir</Dugme>
          </>
        )}
      </p>
      <Izlenebilirlik veri={veri} no={emir.no} git={git} bosMesaj='Bu numaraya bağlı lot, muayene veya NCR yok. Kayıtlarda "İş emri / sipariş" alanına bu numarayı yazın.' />
      <div className="tc-km2-ekler">
        <Ekler veri={veri} yetki={yetki} kol="emir" kimlik={emir._id} eskiKimlikler={emir.eskiKimlikler} no={emir.no} parcaNo={emir.parcaNo} tur="Uygunluk sertifikası (CoC)" />
      </div>
    </div>
  );
}

const NUMARA: Sutun<Emir> = { anahtar: 'no', baslik: 'Numara', hucre: (e) => <><span className="tc-km2-kod">{e.no ?? YOK}</span><span className="tc-km2-iki">{e.tip}</span></>, kirilmaz: true };
const PARCA: Sutun<Emir> = { anahtar: 'parca', baslik: 'Parça', hucre: (e) => <>{e.parcaNo || YOK}<span className="tc-km2-iki">{e.parcaAdi}</span></> };
const TERMIN: Sutun<Emir> = { anahtar: 'termin', baslik: 'Termin', hucre: (e) => trd(e.termin), kirilmaz: true };
const DURUM: Sutun<Emir> = { anahtar: 'durum', baslik: 'Durum', hucre: (e) => <Rozet ton={durumTonu(e.durum)}>{e.durum ?? YOK}</Rozet> };

// 592 B1 c: siparişler Satın alma ve Satış siparişleri'nden gelir; burada eklenmez, düzenlenmez, CSV ile aktarılmaz.
export function Siparisler({ veri, geri, ac }: Pick<Ortak, 'veri'> & { geri: () => void; ac: (kimlik: string) => void }) {
  const eskiler = veri.eskiEmir ?? [];
  const sutunlar: Sutun<Emir>[] = [
    NUMARA, PARCA,
    { anahtar: 'miktar', baslik: 'Miktar', hucre: (e) => e.miktar ?? YOK, hizala: 'sag', mono: true },
    TERMIN,
    {
      anahtar: 'bagli', baslik: 'Bağlı kayıtlar', hucre: (e) => {
        const b = emirBaglari(veri, e.no);
        const ret = retSayisi(b);
        return <>{`${b.lot.length} lot, ${b.insp.length} muayene, ${b.ncr.length} NCR`}{ret > 0 && <> <Rozet ton="hata">{`${ret} ret`}</Rozet></>}</>;
      },
    },
    DURUM,
  ];
  return (
    <div className="tc-km2-emirler">
      <SayfaBasligi
        baslik="Satın alma ve müşteri siparişleri" simge="clipboard-check" geri={{ etiket: 'Üretim emirleri', yap: geri }}
        alt="Lot, muayene ve uygunsuzluklar sipariş numarasıyla bağlanır."
      />
      {veri.emirKaynagiHatasi
        ? <DurumKutusu durum="hata" mesaj={hataIletisi(veri.emirKaynagiHatasi, 'Siparişler alınamadı.')} />
        : (
          <KayitListesi<Emir>
            etiket="Satın alma ve müşteri siparişleri"
            satirlar={emirSirasi(veri.emir.filter((e) => uretimEmriKimligi(e._id) === null))}
            sutunlar={sutunlar}
            ara={emirAranan}
            aramaYeri="Numara, parça, müşteri ara"
            suzgec={{
              etiket: 'Durum', ilk: 'Açık', uyar: (e, d) => e.durum === d,
              secenekler: [{ deger: 'Açık', baslik: 'Açık' }, { deger: 'Kapalı', baslik: 'Kapalı' }, { deger: '', baslik: 'Tümü' }],
            }}
            ac={(e) => { ac(e._id); }}
            bos="Açık sipariş yok. Siparişler Satın alma ve Satış siparişleri'nde açılır."
          />
        )}
      {eskiler.length > 0 && (
        <>
          <h3 className="tc-km2-bolum">Eşleşmeyen eski kayıtlar</h3>
          <p className="tc-km2-emir-parca">Bu kayıtlar Kalite Merkezi'nde elle açılmıştı ve sahibinde karşılığı yok. Salt okunurdur; silinmeleri ayrı karardır.</p>
          <Tablo etiket="Eşleşmeyen eski kayıtlar" satirlar={eskiler} sutunlar={[NUMARA, PARCA, TERMIN, DURUM]} satirAnahtari={(e) => e._id} />
        </>
      )}
    </div>
  );
}
