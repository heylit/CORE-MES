if (typeof document !== 'undefined') {
  // Testlerde modül CSS'i yüklenmez; jsdom bu etiketleri satır içi sayar ve erişilebilir ad, tarayıcıda ayrı kutuda duran yazıları
  // bitişik verir ("Kapanmalar(1)"). Uygulamanın düğme ve sekmeleri esnek kutudur: çocukları blok ölçülür, ad boşlukla ayrılır.
  const kural = document.createElement('style');
  kural.textContent = ':where(a, abbr, b, bdi, cite, code, em, i, label, mark, q, s, small, span, strong, sub, sup, svg, time, u):not([hidden]) { display: block; }';
  document.head.append(kural);

  // jsdom ilk stil sorgusunda varsayılan stil sayfasını çözer (bir kez, yaklaşık 0,1 saniye). Rolle arama stil sorar; çözme burada
  // yapılmazsa her dosyanın ilk beklemesinin (findBy, waitFor) bir saniyesinden yer ve yüklü makinede süre dolar.
  getComputedStyle(document.body).getPropertyValue('display');

  // jsdom'da AnimationEvent yoktur ama ön ekli animasyon özelliği vardır; React bu durumda webkitAnimationEnd dinler, testin animationend'i
  // ona ulaşmaz. Tarayıcıdaki gibi tanımlanır.
  if (!('AnimationEvent' in window)) Object.defineProperty(window, 'AnimationEvent', { configurable: true, writable: true, value: class AnimationEvent extends Event {} });
}
