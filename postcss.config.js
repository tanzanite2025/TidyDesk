import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';
import increaseEveryCssFontSizeByOnePixel from './scripts/increase-every-css-font-size-by-one-pixel.cjs';

export default {
  plugins: [
    tailwindcss(),
    autoprefixer(),
    increaseEveryCssFontSizeByOnePixel
  ]
};
