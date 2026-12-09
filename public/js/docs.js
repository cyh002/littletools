// Docs page: every <button data-copy="id"> copies the text of the element with that id.
import { copyWithFeedback } from './ui.js?v=2';

for (const b of document.querySelectorAll('[data-copy]')) {
  b.addEventListener('click', () => copyWithFeedback(b, document.getElementById(b.dataset.copy).textContent));
}
