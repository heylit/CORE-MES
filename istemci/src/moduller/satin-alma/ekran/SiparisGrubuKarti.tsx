import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { AyrintiliRozet, Dugme, LOGO_DURUM_ADI, LOGO_DURUM_TONU, OnayPenceresi, Rozet, Simge } from '../../../ortak/arayuz/index.ts';
import { GRUP_LOGO_DURDU_NOTU, GRUP_LOGO_NOTU, grupAyirmaNedeni, logodaMi } from '../merkez/siparis-grubu.ts';
import { grupSiparisBelgesi, grupSiparisMetni, printDoc } from '../merkez/docs.ts';
import { backend } from '../merkez/store.ts';
import { copyText, toast } from '../merkez/ui.ts';
import './siparis-grubu.css';

// 4217-2 D3: sipariş grubunun üyeleri, geçmişi ve "Ayır". Üye siparişin kendisi (satır, teslim, finans) değişmez; grup yalnız üst belgedir.
export function SiparisGrubuKarti({ grupId, yazar }: { grupId: string; yazar: boolean }) {
  const istemci = useQueryClient();
  const anahtar = ['satin-alma', 'siparis-grubu', grupId];
  const grup = useQuery({ queryKey: anahtar, queryFn: () => backend.siparisGrubu(grupId) });
  const [onayAcik, onayYaz] = useState(false);
  const [sunuluyor, sunuluyorYaz] = useState(false);
  const g = grup.data;
  if (!g) return <p className="sa-sg-not" role="status">{grup.isError ? 'Grup okunamadı.' : 'Grup okunuyor.'}</p>;
  const neden = grupAyirmaNedeni(g);
  // 4217 D2b: grubun Logo durumu öteki belgelerin ortak Logo rozetiyle (sırada, Logo'da, durdu).
  const logo = g.logoDurumu === null ? null : ({ bekliyor: 'sirada', gonderildi: 'logoda', hata: 'durdu' } as const)[g.logoDurumu];
  // 4217 D2b-2: Logo'daki grup iki aşamada ayrılır; istek sonrası grup "Ayrılıyor" görünür, iptal sonucu gelince ayrılır.
  const logoda = logodaMi(g);
  const ayriliyor = g.durum === 'acik' && g.logoIptalDurumu === 'bekliyor';
  const iptalHatasi = g.durum === 'acik' && g.logoIptalDurumu === 'hata';
  const ayir = () => {
    sunuluyorYaz(true);
    void backend.siparisGrubuAyir(g.id).then((tamam) => {
      sunuluyorYaz(false);
      onayYaz(false);
      if (!tamam) return;
      void istemci.invalidateQueries({ queryKey: anahtar });
      toast(logoda ? `${g.no} grubunun Logo fişi iptal ediliyor; iptal tamamlanınca siparişler tek başına sürer.` : `${g.no} grubu ayrıldı; siparişler tek başına sürer.`);
    });
  };
  const geriAl = () => {
    sunuluyorYaz(true);
    void backend.siparisGrubuAyirmaGeriAl(g.id).then((tamam) => {
      sunuluyorYaz(false);
      if (!tamam) return;
      void istemci.invalidateQueries({ queryKey: anahtar });
      toast(`${g.no} grubunun ayrılması geri alındı; grup Logo'da açık kalır.`);
    });
  };
  return (
    <div className="sa-sg" role="region" aria-label={`Sipariş grubu ${g.no}`}>
      <span className="sa-sg-baslik">
        <Simge ad="layers" />
        <b>{g.no}</b>
        <Rozet ton={g.durum === 'acik' ? 'bilgi' : 'pasif'}>{g.durum === 'acik' ? 'Grup' : 'Ayrıldı'}</Rozet>
        {/* 4468: Logo hatası kartı uzatmaz; neden ve ne yapılacağı rozete basınca. */}
        {logo && <AyrintiliRozet ton={LOGO_DURUM_TONU[logo]} metin={LOGO_DURUM_ADI[logo]} baslik="Grubun Logo durumu" {...(logo === 'durdu' ? { simge: 'alert' as const } : {})}
          {...(g.logoDurumu === 'hata' && g.logoHata ? { ayrinti: <><p>{g.logoHata}</p><p>{GRUP_LOGO_DURDU_NOTU}</p></> } : g.logoKayitNo ? { ayrinti: `Logo kayıt ${g.logoKayitNo}` } : {})} />}
        {iptalHatasi && <AyrintiliRozet ton="hata" simge="alert" metin="Fiş iptali hatası" baslik="Logo fiş iptali" {...(g.logoIptalHata ? { ayrinti: g.logoIptalHata } : {})} />}
        {ayriliyor && <Rozet ton="uyari">Ayrılıyor</Rozet>}
        {iptalHatasi && <Rozet ton="hata">İptal reddedildi</Rozet>}
        {g.logoKayitNo && <small className="sa-sg-no">Logo kayıt {g.logoKayitNo}</small>}
        <small>{[g.tedarikciAdi, g.paraBirimi].filter(Boolean).join(' · ')}</small>
      </span>
      <ul className="sa-sg-uyeler" aria-label="Grubun siparişleri">
        {g.uyeler.map((u) => <li key={u.siparisId}><span className="sa-sg-no">{u.no ?? u.siparisNo}</span><small>{u.talepNo}</small></li>)}
      </ul>
      {g.durum === 'acik' && <small className="sa-sg-not sa-sg-logo">{GRUP_LOGO_NOTU}</small>}
      <ul className="sa-sg-gecmis" aria-label="Grup geçmişi">
        {g.hareketler.map((h) => <li key={h.id}><small>{h.metin}{h.kisiAdi ? ` (${h.kisiAdi})` : ''}</small></li>)}
      </ul>
      {yazar && (
        <>
          {/* 4217 D3: tedarikçiye tek metin; fiyat taşır, yalnız siparişi yazabilene (fiyat gören satın alma) görünür. */}
          <span className="sa-sg-belge-dugmeleri">
            <Dugme simge="file" onClick={() => { void copyText(grupSiparisMetni(g)); }}>Grup sipariş metnini kopyala</Dugme>
            <Dugme simge="printer" onClick={() => { printDoc(grupSiparisBelgesi(g)); }}>Yazdır / PDF</Dugme>
          </span>
          {neden !== null && <small id={`sa-sg-neden-${g.id}`} className="sa-sg-not">{neden}</small>}
          <Dugme simge="rotate" disabled={neden !== null} {...(neden !== null ? { title: neden, 'aria-describedby': `sa-sg-neden-${g.id}` } : {})} onClick={() => { onayYaz(true); }}>{iptalHatasi ? 'Yeniden ayır' : 'Ayır'}</Dugme>
          {iptalHatasi && <Dugme simge="back" disabled={sunuluyor} onClick={geriAl}>Ayırmayı geri al</Dugme>}
          <OnayPenceresi acik={onayAcik} baslik={`${g.no} grubu ayrılsın mı`} onayMetni="Ayır" tehlikeli yukleniyor={sunuluyor} onayla={ayir} vazgec={() => { onayYaz(false); }}>
            {logoda
              ? <p>Logo'daki {g.no} fişi iptal edilir; iptal tamamlanınca siparişler ({g.uyeler.map((u) => u.no ?? u.siparisNo).join(', ')}) gruptan çıkar ve Logo'ya tek başına gider.</p>
              : <p>Siparişler ({g.uyeler.map((u) => u.no ?? u.siparisNo).join(', ')}) gruptan çıkar ve tek başına sürer; {g.no} iptal edilir.</p>}
          </OnayPenceresi>
        </>
      )}
    </div>
  );
}
