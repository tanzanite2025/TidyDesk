const CSS_WIDE_FONT_SIZE_KEYWORDS = new Set([
  'inherit',
  'initial',
  'unset',
  'revert',
  'revert-layer',
  'xx-small',
  'x-small',
  'small',
  'medium',
  'large',
  'x-large',
  'xx-large',
  'xxx-large',
  'larger',
  'smaller'
]);

const FONT_SIZE_LENGTH_RE = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%|vw|vh|vi|vb|vmin|vmax|svw|svh|lvw|lvh|dvw|dvh|ch|ex|cap|ic|lh|rlh)$/i;

function increaseFontSizeValueByOnePixel(rawValue) {
  const value = rawValue.trim();
  const normalizedValue = value.toLowerCase();

  if (CSS_WIDE_FONT_SIZE_KEYWORDS.has(normalizedValue)) {
    return value;
  }

  if (/\+\s*1px\s*\)$/i.test(value)) {
    return value;
  }

  if (FONT_SIZE_LENGTH_RE.test(value)) {
    if (Number.parseFloat(value) === 0) {
      return value;
    }
    return `calc(${value} + 1px)`;
  }

  if (/^(?:calc|min|max|clamp|var)\(/i.test(value)) {
    return `calc(${value} + 1px)`;
  }

  return value;
}

module.exports = {
  postcssPlugin: 'tidydesk-increase-every-css-font-size-by-one-pixel',
  OnceExit(root) {
    root.walkDecls(declaration => {
      if (declaration.prop.toLowerCase() !== 'font-size') {
        return;
      }

      declaration.value = increaseFontSizeValueByOnePixel(declaration.value);
    });
  }
};
