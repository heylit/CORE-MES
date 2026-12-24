import { useState } from 'react';
import {
  IMZA_ANLAMLARI, KURUL_BIRIM_ADLARI, KURUL_HALI_ADLARI, RET_GEREKCESI_ILETISI, YERINE_GEREKCESI_ILETISI, YERINE_IMZA_ANLAMLARI, type KurulHali, type KurulKarari,
} from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import type { CcbGovdesi, KurulSatiri } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { Dugme, Kart, Pencere, Rozet, useBildirim, type RozetTonu } from '../../../ortak/arayuz/index.ts';
import { zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { useKomut } from '../komut.ts';
import { ImzaKutusu } from '../ortak/ImzaKutusu.tsx';

const HAL_TONU: Readonly<Record<KurulHali, RozetTonu>> = {
  onayladi: 'tamam', reddetti: 'hata', bekliyor: 'bilgi', yetkilisiz: 'uyari', imzalanmadi: 'pasif',
};

// Aynı kutu talepte ve değişiklik emri olmadan yürürlüğe giren revizyonun kaydında durur; yalnız adres ve sözler ayrıdır.
export interface KurulKonusu { no: string; yol: string; retNotu: string; retIletisi: string; yetkiliNotu: string }

interface Secim { satir: KurulSatiri; karar: KurulKarari }

function kisiMetni(imza: NonNullable<KurulSatiri['imza']>): string {
  return `${imza.kisiAdi ?? 'Bilinmeyen kişi'}, ${zamanMetni(imza.zaman)}${imza.yerine ? ' (birimin yerine)' : ''}`;
}

// 4952: dört birim ayrı imzalar. Düğme yalnız sunucunun hak tanıdığı satırda çıkar (kendi birimi ya da yetkilisi olmayan birim adına).
export function Kurul({ konu, satirlar }: { konu: KurulKonusu; satirlar: readonly KurulSatiri[] }) {
  const [secim, secimYaz] = useState<Secim | null>(null);
  const onaylayan = satirlar.filter((s) => s.hal === 'onayladi').length;
  const ozet = satirlar.some((s) => s.hal === 'reddetti')
    ? <Rozet ton="hata">Reddedildi</Rozet>
    : <Rozet ton={onaylayan === satirlar.length ? 'tamam' : 'bilgi'}>{`${onaylayan}/${satirlar.length} onay`}</Rozet>;
  return (
    <Kart baslik="Kurul" simge="users" baslikEki={ozet}>
      <ul className="tc-dy-sorular" aria-label="Kurul imzaları">
        {satirlar.map((s) => (
          <li key={s.birim}>
            <div className="tc-dy-kurul-birim">
              <span className="tc-dy-satir-ic"><strong>{KURUL_BIRIM_ADLARI[s.birim]}</strong><Rozet ton={HAL_TONU[s.hal]}>{KURUL_HALI_ADLARI[s.hal]}</Rozet></span>
              {s.imza !== null && <span className="tc-dy-soluk">{kisiMetni(s.imza)}</span>}
              {s.imza?.aciklama && <span>{s.imza.aciklama}</span>}
              {s.hal === 'yetkilisiz' && s.hakkim === null && (
                <span className="tc-dy-soluk">{konu.yetkiliNotu}</span>
              )}
            </div>
            {s.hakkim !== null && (
              <span className="tc-dy-satir-ic">
                <Dugme tur="tehlike" simge="x" onClick={() => { secimYaz({ satir: s, karar: 'ret' }); }}>{s.hakkim === 'yerine' ? 'Birimin yerine reddet' : 'Reddet'}</Dugme>
                <Dugme tur="birincil" simge="check" onClick={() => { secimYaz({ satir: s, karar: 'onay' }); }}>{s.hakkim === 'yerine' ? 'Birimin yerine onayla' : 'Onayla'}</Dugme>
              </span>
            )}
          </li>
        ))}
      </ul>
      {secim !== null && <KurulImzaPenceresi konu={konu} secim={secim} kapat={() => { secimYaz(null); }} />}
    </Kart>
  );
}

function KurulImzaPenceresi({ konu, secim, kapat }: { konu: KurulKonusu; secim: Secim; kapat: () => void }) {
  const { bildir } = useBildirim();
  const [aciklama, aciklamaYaz] = useState('');
  const [yerelHata, yerelHataYaz] = useState<string | undefined>(undefined);
  const ret = secim.karar === 'ret';
  const yerine = secim.satir.hakkim === 'yerine';
  const birim = KURUL_BIRIM_ADLARI[secim.satir.birim];
  const komut = useKomut(konu.yol, () => { bildir('tamam', ret ? konu.retIletisi : `${birim} imzası kaydedildi.`); kapat(); }, 'Kaydedilemedi');
  const gonder = () => {
    if ((ret || yerine) && aciklama.trim() === '') { yerelHataYaz(ret ? RET_GEREKCESI_ILETISI : YERINE_GEREKCESI_ILETISI); return; }
    yerelHataYaz(undefined);
    const govde: CcbGovdesi = { birim: secim.satir.birim, karar: secim.karar, aciklama };
    komut.gonder(govde);
  };
  return (
    <Pencere
      acik kapat={kapat} baslik={`Kurul ${ret ? 'reddi' : 'onayı'}: ${konu.no}, ${birim}${yerine ? ' yerine' : ''}`}
      alt={(
        <>
          <Dugme onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur={ret ? 'tehlike' : 'birincil'} yukleniyor={komut.yukleniyor} onClick={gonder}>{ret ? 'İmzala ve reddet' : 'İmzala ve onayla'}</Dugme>
        </>
      )}
    >
      <div className="tc-dy-form">
        {yerine && <p className="tc-dy-soluk">{`${birim} biriminde yetkili kişi yok. Birimin yerine imzalıyorsunuz; kayıtta ayrı görünür.`}</p>}
        {ret && <p className="tc-dy-soluk">{konu.retNotu}</p>}
        <ImzaKutusu anlam={yerine ? YERINE_IMZA_ANLAMLARI[secim.karar] : IMZA_ANLAMLARI[ret ? 'ccb_ret' : 'ccb_birim_onayi']} aciklama={aciklama} degistir={aciklamaYaz} hata={yerelHata} zorunlu={ret || yerine} />
        {komut.hata && <p className="tc-dy-hata" role="alert">{komut.hata}</p>}
      </div>
    </Pencere>
  );
}
