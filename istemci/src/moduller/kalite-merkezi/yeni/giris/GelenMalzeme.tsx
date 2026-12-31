import { gkkKunyesi } from '#paylasilan/gkk-kunyesi.ts';
import type { KmGirisCevabi, KmGirisKaydi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { IadeNedeni } from '#paylasilan/sozlesme/stok.ts';
import { Bant, Rozet } from '../../../../ortak/arayuz/index.ts';
import { Kopyala } from '../../../../ortak/arayuz/Kopyala.tsx';
import { YOK, zamanKisa } from '../bicim.ts';
import { Bilgi, KartBolumu, TalepBolumu } from './KontrolBolumleri.tsx';
import { DURUM_ADI, DURUM_TONU, GKK_TURU_ADI, miktarMetni } from './ortak.ts';

// Sunucu nedenin kodunu verir; adlar mal kabuldekiyle aynıdır (stok IADE_NEDENI_ADI).
const IADE_NEDENI: Record<IadeNedeni, string> = { hatali: 'Hatalı', nakliye_hasari: 'Nakliye hasarı', yanlis_fazla: 'Yanlış ya da fazla gönderim', diger: 'Diğer' };
const iadeNedeniAdi = (kod: string): string => IADE_NEDENI[kod as IadeNedeni] ?? kod;

// 4892: iadenin asıl lotu kontrol edilen lot değildir; aynı lottan depoda duran parça da şüphelidir, kaliteci onu burada görür.
function IadeBilgisi({ b, birim }: { b: NonNullable<KmGirisKaydi['iadeBilgisi']>; birim: string }) {
  const depoda = b.asilLotEldeki !== null && Number(b.asilLotEldeki) > 0;
  return (
    <>
      <dl className="tc-km-gkk-bilgi" aria-label="İade bilgisi">
        <div><dt>İadeyi gönderen</dt><dd>{b.musteriAdi ?? YOK}</dd></div>
        <div><dt>İade nedeni</dt><dd>{iadeNedeniAdi(b.neden)}</dd></div>
        <div><dt>Sevk edildiği lot</dt><dd className="tc-km-gkk-mono">{b.asilLot ?? YOK}</dd></div>
        <div><dt>Sevk</dt><dd>{b.sevkZamani === null ? 'Sevk bulunamadı' : zamanKisa(b.sevkZamani)}</dd></div>
        <Bilgi ad="Sevk irsaliyesi" deger={b.irsaliyeNo} mono />
        <Bilgi ad="Sipariş" deger={b.siparisNo} mono />
        <Bilgi ad="Emir" deger={b.emirNo} mono />
        <Bilgi ad="Uygunsuzluk" deger={b.ncrNo} mono />
        {b.aciklama !== null && <div className="tc-km-gkk-bilgi-genis"><dt>İade açıklaması</dt><dd>{b.aciklama}</dd></div>}
      </dl>
      {depoda && <Bant ton="uyari" rol="status">Aynı lottan depoda {miktarMetni(b.asilLotEldeki!)} {birim} var; onları da kontrol edin.</Bant>}
    </>
  );
}

export function GkkKimligi({ c: { kayit: k, ayrinti: a } }: { c: KmGirisCevabi }) {
  return (
    <div className="tc-km-gf-kimlik" aria-label="GKK numarası" role="group">
      <span className="tc-km-gkk-soluk">GKK no</span>
      {k.gkkNo !== null
        ? <><b className="tc-km-gkk-mono">{k.gkkNo}</b><Kopyala metin={k.gkkNo} etiket="GKK numarasını kopyala" /></>
        : k.durum === 'gkk_bekliyor' ? <><b>Kaydedince verilir</b><small className="tc-km-gkk-soluk">örnek {a.gkkNoBicimi}</small></> : <b>Numarasız (eski kayıt)</b>}
      <Rozet ton="bilgi">{GKK_TURU_ADI[k.gkkTuru]}</Rozet>
      <Rozet ton={DURUM_TONU[k.durum]}>{DURUM_ADI[k.durum]}</Rozet>
    </div>
  );
}

// 5677: bütün künye sık tablodadır; bulunamayan alan çizgiyle görünür, uydurulmaz.
export function GelenMalzeme({ c }: { c: KmGirisCevabi }) {
  const { kayit: k, ayrinti: a } = c;
  return (
    <>
      <div className="tc-km-gf-kunyeler">
        {gkkKunyesi(c).map((g) => (
          <section key={g.baslik} aria-label={g.baslik}>
            <h4>{g.baslik}</h4>
            <dl className="tc-km-gf-kunye">
              {g.alanlar.map((x) => (
                <div key={x.ad} className={x.genis ? 'tc-km-gf-genis' : undefined}><dt>{x.ad}</dt><dd>{x.deger === null ? YOK : x.ton ? <Rozet ton={x.ton}>{x.deger}</Rozet> : x.deger}</dd></div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {k.yenidenGiris && <Bant ton="uyari" rol="status">{k.yenidenGiris}</Bant>}
      {k.iadeBilgisi && <IadeBilgisi b={k.iadeBilgisi} birim={k.birim ?? ''} />}
      <div className="tc-km-gf-acilirlar">
        <TalepBolumu t={a.talep} siparissiz={k.siparisNo === null} iade={k.iade === true} />
        <KartBolumu a={a} parca={k.gkkTuru === 'yari_mamul' || k.gkkTuru === 'mamul'} />
      </div>
    </>
  );
}
