import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KmIadeKarari } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import {
  hataliToplami, iadeKarariAsimi, iadeKararMetni, iadeKararOzeti, iadeKarariDurumu, iadeMrbKarari, iadeNcrSurdur, iadeOnaySonucu, kararSatiriMetni, yenidenKontrolEngeli, type IadeKararSatiri,
} from './iade-karari-kurallar.ts';

const karar = (k: KmIadeKarari, miktar: string, irsaliyeNo: string | null = null): IadeKararSatiri => ({ asama: 'karar', karar: k, miktar, saglam: null, hatali: null, not: `ORN ${k}`, irsaliyeNo });
const kontrol = (saglam: string, hatali: string): IadeKararSatiri => ({ asama: 'yeniden_kontrol', karar: null, miktar: null, saglam, hatali, not: null, irsaliyeNo: null });

test('iade kararı: kalan bekler, yeniden işlenen kontrol edilene kadar iade bitmez, hatalı çıkan yeniden bekler', () => {
  assert.deepEqual(iadeKarariDurumu('3.000', []), { bekleyen: '3', yenidenIslenen: '0', bitti: false });
  assert.deepEqual(iadeKarariDurumu('0', []), { bekleyen: '0', yenidenIslenen: '0', bitti: true });
  assert.deepEqual(iadeKarariDurumu('3', [karar('hurda', '1')]), { bekleyen: '2', yenidenIslenen: '0', bitti: false });
  const l = [karar('hurda', '1'), karar('yeniden_isle', '2')];
  assert.deepEqual(iadeKarariDurumu('3', l), { bekleyen: '0', yenidenIslenen: '2', bitti: false });
  assert.deepEqual(iadeKarariDurumu('3', [...l, kontrol('1', '1')]), { bekleyen: '1', yenidenIslenen: '0', bitti: false });
  assert.deepEqual(iadeKarariDurumu('3', [...l, kontrol('1', '1'), karar('geri_gonder', '1')]), { bekleyen: '0', yenidenIslenen: '0', bitti: true });
  assert.deepEqual(iadeKarariDurumu('0.3', [karar('kabul', '0.1'), karar('hurda', '0.2')]), { bekleyen: '0', yenidenIslenen: '0', bitti: true }, 'ondalık toplam kayan noktaya düşmez');
});

test('iade kararı: karar toplamı bekleyeni, yeniden kontrol yeniden işleneni aşamaz', () => {
  assert.equal(iadeKarariAsimi(['1', '2'], '3'), null);
  assert.match(iadeKarariAsimi(['1', '2.001'], '3') ?? '', /3\.001, kararı bekleyen 3/);
  assert.equal(yenidenKontrolEngeli('1', '1', '2'), null);
  assert.match(yenidenKontrolEngeli('2', '1', '2') ?? '', /aşıyor/);
  assert.match(yenidenKontrolEngeli('0', '0', '2') ?? '', /girin/);
});

test('iade kararı: uygunsuzluğun tek alanına en çok adedin kararı, eşitlikte ağır olanı yazılır', () => {
  assert.equal(iadeMrbKarari([]), 'Karar bekliyor');
  assert.equal(iadeMrbKarari([karar('hurda', '1'), karar('kabul', '2')]), 'Olduğu gibi kabul');
  assert.equal(iadeMrbKarari([karar('hurda', '2'), karar('kabul', '1'), karar('kabul', '1')]), 'Hurda');
  assert.equal(iadeMrbKarari([karar('yeniden_isle', '3'), kontrol('0', '3'), karar('hurda', '3')]), 'Hurda', 'yine hatalı çıkan sonraki kararıyla sayılır');
  assert.equal(iadeKararMetni([karar('yeniden_isle', '2.5'), karar('hurda', '1')], 'kg'), '1 kg hurda, 2,5 kg yeniden işle');
  assert.equal(kararSatiriMetni(karar('geri_gonder', '1', 'ORN-9'), null), '1 adet müşteriye geri gönder (irsaliye ORN-9): ORN geri_gonder');
});

test('iade kararı: onay geçmişi hepsi ret ise ret, hepsi depoda kaldıysa onay, karışıksa kapandı', () => {
  assert.equal(iadeOnaySonucu([karar('hurda', '1'), karar('geri_gonder', '2')]), 'reddedildi');
  assert.equal(iadeOnaySonucu([karar('kabul', '1'), karar('sartli_kabul', '2')]), 'onaylandi');
  assert.equal(iadeOnaySonucu([karar('hurda', '2'), karar('kabul', '1')]), 'kapandi');
  assert.equal(iadeOnaySonucu([karar('yeniden_isle', '2'), kontrol('2', '0')]), 'onaylandi');
  assert.equal(iadeOnaySonucu([karar('yeniden_isle', '2'), kontrol('0', '2'), karar('hurda', '2')]), 'reddedildi', 'yine hatalı çıkan sonraki kararıyla sayılır');
  assert.equal(iadeOnaySonucu([karar('yeniden_isle', '2'), kontrol('1', '1'), karar('hurda', '1')]), 'kapandi');
});

test('iade kararı: lot özetinde depoda kalan parçanın kararı öndedir', () => {
  assert.equal(iadeKararOzeti([]), null);
  assert.deepEqual(iadeKararOzeti([karar('hurda', '2'), karar('sartli_kabul', '1')]), { karar: 'sartli_kabul', miktar: '1', not: 'ORN sartli_kabul' });
  assert.deepEqual(iadeKararOzeti([karar('hurda', '2'), karar('yeniden_isle', '1'), kontrol('1', '0')]), { karar: 'kabul', miktar: '1', not: 'ORN yeniden_isle' });
  assert.deepEqual(iadeKararOzeti([karar('hurda', '2'), karar('geri_gonder', '1')]), { karar: 'red', miktar: '3', not: 'ORN hurda · ORN geri_gonder' });
});

test('iade kararı: kayıt bekleyen kalmayınca kapanır; lot ya da emir yazılıysa açık kalır, önceki gerekçe durur', () => {
  const onceki = { durum: 'Açık', lot: '', emir: '', mrb: 'Karar bekliyor', mrbGerekce: 'ORN önce', ciddiyet: 'Majör', sorumlu: 'ORN', miktar: 5 };
  const g = { ek: 'ORN ek', ciddiyet: 'Kritik', bitti: true, hatali: hataliToplami(['2.000', null, '1']) };
  assert.deepEqual(iadeNcrSurdur(onceki, [karar('hurda', '3')], g), { ...onceki, durum: 'Kapalı', mrb: 'Hurda', mrbGerekce: 'ORN önce\nORN ek', ciddiyet: 'Kritik', miktar: 3 });
  assert.equal(iadeNcrSurdur(onceki, [karar('hurda', '1')], { ...g, bitti: false })['durum'], 'Açık');
  assert.equal(iadeNcrSurdur({ ...onceki, lot: 'ORN-LT' }, [karar('hurda', '3')], g)['durum'], 'Açık');
  assert.equal(iadeNcrSurdur({ ...onceki, emir: 'ORN-UE' }, [karar('hurda', '3')], g)['durum'], 'Açık');
  assert.equal(iadeNcrSurdur(onceki, [karar('hurda', '3')], { ...g, ciddiyet: null })['ciddiyet'], 'Majör');
});
