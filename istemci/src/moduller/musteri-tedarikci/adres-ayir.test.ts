import { describe, expect, it } from 'vitest';
import { adresiAyir } from './adres-ayir.ts';

const parca = (m: string) => { const a = adresiAyir(m); return [a.adres, a.ilce, a.il, a.postaKodu]; };

describe('adresiAyir (5502 T12)', () => {
  it.each([
    ['posta kodu, ilçe/il', 'Örnek Mah. 12. Sok. No: 5 16120 Nilüfer/Bursa', ['Örnek Mah. 12. Sok. No: 5', 'Nilüfer', 'Bursa', '16120']],
    ['çok satır ve ülke', 'Örnek Mah.\n12. Sok. No: 5\n34710 Kadıköy / İstanbul / Türkiye', ['Örnek Mah. 12. Sok. No: 5', 'Kadıköy', 'İstanbul', '34710']],
    ['ülke büyük harfle', 'Örnek Cad. No: 3 06370 OSTİM ANKARA TÜRKİYE', ['Örnek Cad. No: 3', 'OSTİM', 'Ankara', '06370']],
    ['il noktasız I ile', 'ORNEK CAD. NO: 3 34710 KADIKOY/ISTANBUL', ['ORNEK CAD. NO: 3', 'KADIKOY', 'İstanbul', '34710']],
    ['posta kodu en sonda', 'Örnek Mah. No: 5 Nilüfer/Bursa 16120', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '16120']],
    ['posta kodu yok', 'Örnek Mah. No: 5 Nilüfer/Bursa', ['Örnek Mah. No: 5', 'Nilüfer', 'Bursa', '']],
    ['çok sözcüklü ilçe, posta kodundan sonra', 'Örnek Cad. 1 16500 Mustafa Kemal Paşa/Bursa', ['Örnek Cad. 1', 'Mustafa Kemal Paşa', 'Bursa', '16500']],
  ])('%s', (_, metin, beklenen) => { expect(parca(metin)).toEqual(beklenen); });

  it.each([
    ['posta kodu ile il arasında ilçe yoksa ilçe boş', 'Örnek Sanayi Sitesi 16120 Bursa', ['Örnek Sanayi Sitesi', '', 'Bursa', '16120']],
    ['çok sözcüklü ilçenin başı belirsizse adreste kalır', 'Örnek Yolu Mustafa Kemal Paşa/Bursa', ['Örnek Yolu Mustafa Kemal Paşa', '', 'Bursa', '']],
    ['bina numarası posta kodu değildir', 'Örnek Cad. No:12345 Nilüfer/Bursa', ['Örnek Cad. No:12345', 'Nilüfer', 'Bursa', '']],
    ['beş haneli sokak posta kodu değildir', '10023 Sok. No: 5 Çiğli/İzmir', ['10023 Sok. No: 5', 'Çiğli', 'İzmir', '']],
    ['telefon posta kodu değildir', 'Örnek Cad. 5 Tel: 0224-12345', ['Örnek Cad. 5 Tel: 0224-12345', '', '', '']],
    ['il adı sonda değilse il değildir', 'Ankara Cad. No: 5 Örnek Mah.', ['Ankara Cad. No: 5 Örnek Mah.', '', '', '']],
    ['tanınmayan il', 'Örnek Str. 5 80331 München', ['Örnek Str. 5 München', '', '', '80331']],
    ['boş', '  ', ['', '', '', '']],
  ])('emin olunmayan parça ayrılmaz: %s', (_, metin, beklenen) => { expect(parca(metin)).toEqual(beklenen); });
});
