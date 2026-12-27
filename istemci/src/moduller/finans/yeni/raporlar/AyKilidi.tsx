import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import type { donemKilitleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import { AcilirBolum, Bant, CokSatir, Dugme, Pencere, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { YOK } from '../bicim.ts';
import { ymLong } from '../motor.ts';
import { ONAYLAR_ANAHTARI, onayTalepleriOku } from '../onaylar/veri.ts';
import { useFinansKomutu, type FinansVerisi } from '../veri.ts';
import { bekleyenTalepSayisi, odenmemisDuzenliler } from './hesap.ts';

type KilitCevabi = z.infer<typeof donemKilitleriCevabi>;
type KilitSatiri = KilitCevabi['gecmis'][number];

export const useDonemKilitleri = () => useQuery({ queryKey: ['finans', 'donem-kilitleri'], queryFn: () => api.get<KilitCevabi>('/finans/donem-kilitleri') });

// Kilitli ayın bandı: kim, ne zaman, hangi gerekçeyle. Açma düğmesi yalnız yetkisi olanda (yönetici).
export function KilitBandi({ ay, son, acabilir, ac }: { ay: string; son: KilitSatiri | undefined; acabilir: boolean; ac: () => void }) {
  return (
    <Bant
      rol="note" baslik={`${ymLong(ay)} kilitli`}
      {...(acabilir ? { eylem: <Dugme tur="ikincil" onClick={ac}>Ayı aç</Dugme> } : {})}
    >
      {son && <>{son.kisiAdi ?? YOK}, {tarihSaatMetni(son.zaman)}. {son.neden && <>Gerekçe: {son.neden}</>}</>}
      {!acabilir && <div>Düzeltme gerekirse ayı yönetici açar.</div>}
    </Bant>
  );
}

export function KilitGecmisi({ satirlar }: { satirlar: readonly KilitSatiri[] }) {
  return (
    <AcilirBolum baslik="Kilit geçmişi" sayi={satirlar.length} simge="clock">
      <ul className="tc-fr-kilit-gecmisi">
        {satirlar.map((g) => (
          <li key={g.id}>
            <b>{g.islem === 'kilitle' ? 'Kilitlendi' : 'Açıldı'}</b>
            <span className="tc-fr-soluk">{g.kisiAdi ?? YOK}, {tarihSaatMetni(g.zaman)}</span>
            {g.neden && <span>{g.neden}</span>}
          </li>
        ))}
      </ul>
    </AcilirBolum>
  );
}

const EN_AZ = 3, EN_COK = 300;
// Kilitleme ve açma aynı pencerenin iki hâlidir: açmada gerekçe hep, kilitlemede yalnız eksik madde varken istenir.
export function KilitPenceresi({ islem, ay, finans, eksikler, sonrakiKilitli, kapat, tamam }: {
  islem: 'kilitle' | 'ac'; ay: string; finans: FinansVerisi; eksikler: readonly string[]; sonrakiKilitli: string | null; kapat: () => void; tamam: () => void;
}) {
  const komut = useFinansKomutu();
  const { bildir } = useBildirim();
  const [istekKimligi] = useState(yeniIstekKimligi);
  const [neden, nedenYaz] = useState('');
  const [hata, hataYaz] = useState<string | null>(null);
  const kilitleme = islem === 'kilitle';
  const talepler = useQuery({ queryKey: ONAYLAR_ANAHTARI, queryFn: onayTalepleriOku, enabled: kilitleme });
  const duzenliler = kilitleme ? odenmemisDuzenliler(finans, ay) : [];
  const bekleyen = bekleyenTalepSayisi(talepler.data?.talepler ?? [], ay);
  const gerekceli = !kilitleme || eksikler.length > 0;
  // Cevap gelmeden kapatılan pencerenin sonucu da görünür: başarı bantta, hata bildirimde.
  const acik = useRef(true), gidiyor = useRef(false);
  useEffect(() => { acik.current = true; return () => { acik.current = false; }; }, []);
  const gonder = async () => {
    if (gidiyor.current) return;
    const metin = neden.trim();
    if (gerekceli && metin.length < EN_AZ) { hataYaz(`Gerekçe en az ${String(EN_AZ)} karakter.`); return; }
    const uc = kilitleme ? 'POST /finans/donem-kilitle' : 'POST /finans/donem-ac';
    gidiyor.current = true;
    try {
      await komut.mutateAsync({ komutlar: [{ uc, govde: { donem: ay, ...(gerekceli ? { neden: metin } : {}) }, tekrar: true, basari: '' }], istekKimligi });
      bildir('tamam', `${ymLong(ay)} ${kilitleme ? 'kilitlendi' : 'açıldı'}.`);
      if (acik.current) { tamam(); kapat(); }
    } catch (h) {
      const ileti = hataIletisi(h, kilitleme ? 'Ay kilitlenemedi.' : 'Ay açılamadı.');
      if (acik.current) hataYaz(ileti); else bildir('hata', ileti);
    } finally {
      gidiyor.current = false;
    }
  };
  return (
    <Pencere
      acik kapat={kapat} baslik={kilitleme ? `${ymLong(ay)} kilitlensin mi?` : `${ymLong(ay)} açılsın mı?`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" {...(kilitleme ? { simge: 'lock' as const } : {})} yukleniyor={komut.isPending} onClick={() => { void gonder(); }}>{kilitleme ? 'Ayı kilitle' : 'Ayı aç'}</Dugme>
        </>
      )}
    >
      <div className="tc-fr-kilit-pencere">
        <p>{kilitleme
          ? 'Bu aya tarihli fatura, ödeme ve çek artık eklenmez, değişmez, iptal edilmez. Ayı yalnız yönetici yeniden açar.'
          : 'Bu aya yeniden kayıt girilir ve düzeltilir. İş bitince ayı tekrar kilitleyin.'}</p>
        {kilitleme && eksikler.length > 0 && (
          <Bant ton="uyari" rol="note" baslik={`${String(eksikler.length)} madde tamamlanmadı`}>
            <ul className="tc-fr-kilit-eksik">{eksikler.map((e) => <li key={e}>{e}</li>)}</ul>
          </Bant>
        )}
        {duzenliler.length > 0 && <p>Ödenmemiş {String(duzenliler.length)} düzenli ödeme var ({duzenliler.join(', ')}). Kilitlenince bu ay için ödendi yazılamaz.</p>}
        {kilitleme && bekleyen > 0 && <p>Bu aya tarihli {String(bekleyen)} onay talebi bekliyor. Kilitlenince uygulanamaz.</p>}
        {kilitleme && talepler.isError && <p>Bekleyen onay talepleri okunamadı.</p>}
        {!kilitleme && sonrakiKilitli !== null && <p>{ymLong(sonrakiKilitli)} kilitli kaldıkça bütçe, faiz ve sabit kıymet kaydı bu ayda yine değişmez.</p>}
        {gerekceli && (
          <CokSatir
            etiket={kilitleme ? 'Neden eksikle kilitleniyor?' : 'Neden açılıyor?'} value={neden} maxLength={EN_COK} hata={hata ?? undefined}
            onChange={(e) => { nedenYaz(e.target.value); hataYaz(null); }}
          />
        )}
        {!gerekceli && hata && <Bant ton="hata">{hata}</Bant>}
      </div>
    </Pencere>
  );
}
