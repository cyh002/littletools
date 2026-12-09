// When framed by LittleTools, hide page chrome and report height. Only a height number leaves this frame.
if (window.parent !== window && location.pathname.startsWith('/embed/')) {
  document.body.classList.add('embedded');
  const main = document.querySelector('main');
  let last = 0;
  const report = () => {
    const height = Math.ceil(main.getBoundingClientRect().height) + 4;
    if (height > 0 && height !== last) {
      last = height;
      window.parent.postMessage({ type: 'littletools:height', height }, 'https://tools.chriscyanya.com');
    }
  };
  new ResizeObserver(report).observe(main);
  window.addEventListener('pageshow', report);
  report();
}
