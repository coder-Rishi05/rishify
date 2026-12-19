import { useEffect, type ReactNode } from 'react';
import { SakuraPetals } from '../components/theme/SakuraPetals';
import { applyThemeToDom, useThemeStore } from '../store/theme';

interface ThemeProviderProps {
  children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps) {
  const themeState = useThemeStore();

  useEffect(() => {
    applyThemeToDom(themeState);
  }, [
    themeState.theme,
    themeState.activeCustomPreset,
    themeState.fontPack,
    themeState.density,
    themeState.textSize,
    themeState.motion,
    themeState.surfaceStyle,
    themeState.iconStyle,
  ]);

  return (
    <>
      <div className="rishify-aurora-mesh" aria-hidden="true" />
      <div className="rishify-grain" aria-hidden="true" />
      <SakuraPetals />
      <div className="relative z-10 h-full">{children}</div>
    </>
  );
}
