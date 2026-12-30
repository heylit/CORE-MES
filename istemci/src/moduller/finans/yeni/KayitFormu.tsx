import { useState, type ReactNode } from 'react';
import { Dugme, DurumKutusu, Girdi, Pencere, Secim, useBildirim } from '../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { cekDugmeleri, cekDurumKomutu, cekEkAlanIster, firmaEtiketleri, OLAYLAR, takiptekiCekler, type AkisDegerleri, type CekDurumu, type KomutSonucu, type OlayTuru } from './akislar.ts';
import { FaturaFormu } from './FaturaFormu.tsx';
import { IadeFormu } from './IadeFormu.tsx';
import { OdemeFormu } from './OdemeFormu.tsx';
import { hesapSecenekleri } from './kayit-formu-ortak.tsx';
import { KisaForm } from './KisaFormlar.tsx';
import { kisaTarih, paraMetni } from './bicim.ts';
import { firmaEtiketi, type SunucuCeki } from './donustur.ts';
import { diffDays } from './motor.ts';
import { OlaySecici } from './OlaySecici.tsx';
import { useFinansKomutu, useFinansYetkisi, type FinansVerisi } from './veri.ts';

// Kayıt çekmecesi: önce "Ne oldu?", sonra olayın formu; ikisi de yan penceredir (prototipteki çekmece). Form penceresi
// kaydedilmemiş değişiklikte kapatmadan önce sorar; seçici ve çekin durumu form değildir, düz pencerede açılır.
export function KayitCekmecesi({ acik, tur, ilk, finans, kapat, sec }: {
  acik: boolean;
  tur: OlayTuru | null;
  ilk?: Partial<AkisDegerleri> | undefined;
  finans: FinansVerisi;
  kapat: () => void;
  sec: (tur: OlayTuru | null) => void;
}) {
  if (tur === null || tur === 'cekdurum') {
    return (
      <Pencere acik={acik} kapat={kapat} baslik={tur ? OLAYLAR[tur].baslik : 'Ne oldu?'} tur="yan">
        {tur === null ? <OlaySecici sec={(t) => sec(t)} /> : <CekDurumu finans={finans} geri={() => sec(null)} />}
      </Pencere>
    );
  }
  const ozellikler = { acik, ilk, finans, kapat, geri: () => sec(null) };
  if (tur === 'satis' || tur === 'alis') return <FaturaFormu key={tur} tur={tur} {...ozellikler} />;
  if (tur === 'iadesat' || tur === 'iadealis') return <IadeFormu key={tur} tur={tur} {...ozellikler} />;
  if (tur === 'tahsilat' || tur === 'odeme' || tur === 'cekal' || tur === 'cekver') return <OdemeFormu key={tur} tur={tur} {...ozellikler} />;
  return <KisaForm key={tur} tur={tur} {...ozellikler} />;
}

/* ---------- Çekin durumu ---------- */
function CekDurumu({ finans, geri }: { finans: FinansVerisi; geri: () => void }) {
  const { V, motor } = finans;
  const cekler = takiptekiCekler(V);
  const [ek, ekYaz] = useState<{ cek: SunucuCeki; durum: CekDurumu } | null>(null);
  return (
    <div className="tc-fy-form">
      <div className="tc-fy-form-ust">
        <Dugme simge="chev-left" onClick={geri}>Olay seç</Dugme>
        <p className="tc-fy-not">{OLAYLAR.cekdurum.aciklama}</p>
      </div>
      {cekler.length === 0 && <DurumKutusu durum="bos" mesaj="Takipte çek veya senet yok." />}
      {cekler.map((c) => {
        const g = diffDays(c.vade, motor.bugun);
        return (
          <div key={c.id} className="tc-fy-cek">
            <div className="tc-fy-satir">
              <span>
                <b>{firmaEtiketi(V, c.firmaId)}</b>
                <small>{c.yon === 'alinan' ? 'Alınan' : 'Verilen'} {c.tur === 'senet' ? 'senet' : 'çek'} · {c.banka ?? '—'} · vade {kisaTarih(c.vade)} ({g < 0 ? `${Math.abs(g)} gün geçti` : `${g} gün kaldı`})</small>
              </span>
              <b className="tc-fy-tutar">{paraMetni(c.tutar, c.paraBirimi)}</b>
            </div>
            <CekDugmeleri finans={finans} cek={c} ekAc={(durum) => ekYaz({ cek: c, durum })} />
            {ek?.cek.id === c.id && <CekEkFormu finans={finans} cek={c} durum={ek.durum} kapat={() => ekYaz(null)} />}
          </div>
        );
      })}
      <p className="tc-fy-not">"Tahsil edildi" seçildiğinde tutar nakde eklenir. "Ciro ettim" seçilirse nakde eklenmez; çek bir borcu kapatmak için başkasına verilmiştir.</p>
    </div>
  );
}

function sonucuGonder(sonuc: KomutSonucu, komut: ReturnType<typeof useFinansKomutu>, bildir: ReturnType<typeof useBildirim>['bildir'], sonra?: () => void) {
  if ('hata' in sonuc) { bildir('hata', sonuc.hata); return; }
  komut.mutate({ komutlar: sonuc.komutlar, istekKimligi: yeniIstekKimligi() }, {
    onSuccess: () => { bildir('tamam', sonuc.komutlar[0]!.basari); sonra?.(); },
    onError: (h) => bildir('hata', hataIletisi(h, 'İşlem yapılamadı.')),
  });
}

function CekDugmeleri({ finans, cek, ekAc }: { finans: FinansVerisi; cek: SunucuCeki; ekAc: (durum: CekDurumu) => void }) {
  const komut = useFinansKomutu();
  const { bildir } = useBildirim();
  const { cekYonet: yonet } = useFinansYetkisi();
  const tikla = (durum: CekDurumu) => {
    if (cekEkAlanIster(durum)) { ekAc(durum); return; }
    sonucuGonder(cekDurumKomutu(finans.V, finans.motor, cek, durum), komut, bildir);
  };
  return (
    <div className="tc-fy-dugmeler">
      {cekDugmeleri(cek, yonet).map((b) => (
        <Dugme key={b.durum} tur={b.tehlike ? 'tehlike' : 'ikincil'} yukleniyor={komut.isPending} onClick={() => tikla(b.durum)}>{b.baslik}</Dugme>
      ))}
    </div>
  );
}

function CekEkFormu({ finans, cek, durum, kapat }: { finans: FinansVerisi; cek: SunucuCeki; durum: CekDurumu; kapat: () => void }) {
  const { V, motor } = finans;
  const komut = useFinansKomutu();
  const { bildir } = useBildirim();
  const [hesap, hesapYaz] = useState(hesapSecenekleri(V, ['banka'], cek.paraBirimi)[0]?.deger ?? '');
  const [party, partyYaz] = useState('');
  const [tarih, tarihYaz] = useState(motor.bugun);
  const ister = cekEkAlanIster(durum);
  const liste = firmaEtiketleri(V, 'gider');
  let alanlar: ReactNode;
  if (ister === 'hesap') {
    alanlar = <Secim etiket="Hesap" value={hesap} bosSecenek="Hesap seçin" secenekler={hesapSecenekleri(V, ['banka'], cek.paraBirimi)} onChange={(e) => hesapYaz(e.target.value)} />;
  } else {
    alanlar = (
      <>
        <Girdi etiket="Ciro edilen tedarikçi" list="tc-fy-ciro" required value={party} onChange={(e) => partyYaz(e.target.value)} autoComplete="off" />
        <datalist id="tc-fy-ciro">{liste.map((f) => <option key={f} value={f} />)}</datalist>
        <p className="tc-fy-not">Tedarikçinin açık faturaları en eski vadeden başlayarak kapatılır; artan avans olur.</p>
      </>
    );
  }
  return (
    <form className="tc-fy-grup" aria-label={durum === 'ciro' ? 'Çeki ciro et' : 'Çek sonucu'}
      onSubmit={(e) => { e.preventDefault(); sonucuGonder(cekDurumKomutu(V, motor, cek, durum, { hesap, party, tarih }), komut, bildir, kapat); }}>
      {alanlar}
      <Girdi etiket="Tarih" type="date" value={tarih} onChange={(e) => tarihYaz(e.target.value)} />
      <div className="tc-fy-dugmeler">
        <Dugme onClick={kapat}>Vazgeç</Dugme>
        <Dugme type="submit" tur="birincil" simge="check" yukleniyor={komut.isPending}>{durum === 'ciro' ? 'Ciroyu kaydet' : 'Kaydet'}</Dugme>
      </div>
    </form>
  );
}
