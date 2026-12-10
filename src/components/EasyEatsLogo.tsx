import React from 'react';

export const EASY_EATS_LOGOS = {
  horizontalRedOnWhite: '/assets/aistudio/5_20261120_104527_0004_8c2741a8.png',
  horizontalWhiteOnRed: '/assets/aistudio/d121e9fb-cd72-48bc-b059-046972796b3c_20261207_103920_0000_c9b3f4f4.png',
  stackedRedOnWhite: '/assets/aistudio/4_20261120_104527_0003_f969222c.png',
  stackedWhiteOnRed: '/assets/aistudio/3_20261120_104527_0002_61f06ce0.png',
  wordmarkWhiteOnRed: '/assets/aistudio/2_20261120_104527_0001_2a324e3b.png',
};

interface EasyEatsLogoProps {
  variant?: 'light' | 'brand' | 'stacked-light' | 'stacked-brand';
  className?: string;
  imgClassName?: string;
}

/**
 * Renders the authentic supplied Easy Eats brand artwork cleanly framed
 * without square-canvas dead whitespace around the horizontal lockup.
 */
export const EasyEatsLogo: React.FC<EasyEatsLogoProps> = ({
  variant = 'light',
  className = '',
  imgClassName = 'w-[162px] h-[162px]',
}) => {
  if (variant === 'stacked-light' || variant === 'stacked-brand') {
    const src =
      variant === 'stacked-brand'
        ? EASY_EATS_LOGOS.stackedWhiteOnRed
        : EASY_EATS_LOGOS.stackedRedOnWhite;
    return (
      <div
        className={`relative overflow-hidden flex items-center justify-center ${className}`}
      >
        <img
          src={src}
          alt="Easy Eats"
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover scale-[1.22] ${
            variant === 'stacked-light' ? 'mix-blend-multiply' : ''
          }`}
        />
      </div>
    );
  }

  const src =
    variant === 'brand'
      ? EASY_EATS_LOGOS.horizontalWhiteOnRed
      : EASY_EATS_LOGOS.horizontalRedOnWhite;

  return (
    <div
      className={`relative overflow-hidden flex items-center justify-center shrink-0 ${
        className || 'h-11 w-[156px]'
      }`}
    >
      <img
        src={src}
        alt="Easy Eats"
        referrerPolicy="no-referrer"
        className={`max-w-none object-contain ${imgClassName} ${
          variant === 'light' ? 'mix-blend-multiply' : ''
        }`}
      />
    </div>
  );
};
