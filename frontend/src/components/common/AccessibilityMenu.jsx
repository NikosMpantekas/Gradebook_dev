import React, { useState, useEffect, useCallback } from 'react';
import { PersonStanding } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button';
import { Switch } from '../ui/switch';
import { Label } from '../ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuPortal,
  DropdownMenuSubContent,
} from '../ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from '../ui/tooltip';
import { useTheme } from '../../contexts/ThemeContext';
import { cn } from '../../lib/utils';

const FONT_SIZES = [
  { key: 'sm', label: 'S' },
  { key: 'md', label: 'M' },
  { key: 'lg', label: 'L' },
  { key: 'xl', label: 'XL' },
];

const AccessibilityToggle = ({ id, label, checked, onCheckedChange, className }) => (
  <div className={cn('flex items-center justify-between gap-3 py-2', className)}>
    <Label
      htmlFor={id}
      className="text-sm font-normal text-foreground cursor-pointer flex-1"
    >
      {label}
    </Label>
    <Switch
      id={id}
      checked={checked}
      onCheckedChange={onCheckedChange}
    />
  </div>
);

const AccessibilityMenu = ({ variant = 'popover' }) => {
  const { t } = useTranslation();
  const { currentTheme, switchTheme } = useTheme();

  const [fontSize, setFontSize] = useState(() => localStorage.getItem('a11y-font-size') || 'md');
  const [reduceMotion, setReduceMotion] = useState(() => localStorage.getItem('a11y-reduce-motion') === 'true');
  const [dyslexiaFont, setDyslexiaFont] = useState(() => localStorage.getItem('a11y-dyslexia-font') === 'true');
  const [highContrast, setHighContrast] = useState(() => currentTheme === 'high-contrast');
  const [previousTheme, setPreviousTheme] = useState(() => localStorage.getItem('a11y-previous-theme') || 'default');

  const applyFontSize = useCallback((size) => {
    const root = document.documentElement;
    FONT_SIZES.forEach(({ key }) => root.classList.remove(`font-size-${key}`));
    root.classList.add(`font-size-${size}`);
    localStorage.setItem('a11y-font-size', size);
  }, []);

  const applyReduceMotion = useCallback((enabled) => {
    document.documentElement.classList.toggle('reduce-motion', enabled);
    localStorage.setItem('a11y-reduce-motion', String(enabled));
  }, []);

  const applyDyslexiaFont = useCallback((enabled) => {
    document.documentElement.classList.toggle('dyslexia-font', enabled);
    localStorage.setItem('a11y-dyslexia-font', String(enabled));
  }, []);

  useEffect(() => {
    applyFontSize(fontSize);
    applyReduceMotion(reduceMotion);
    applyDyslexiaFont(dyslexiaFont);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setHighContrast(currentTheme === 'high-contrast');
  }, [currentTheme]);

  const handleFontSize = (size) => {
    setFontSize(size);
    applyFontSize(size);
  };

  const handleReduceMotion = (checked) => {
    setReduceMotion(checked);
    applyReduceMotion(checked);
  };

  const handleDyslexiaFont = (checked) => {
    setDyslexiaFont(checked);
    applyDyslexiaFont(checked);
  };

  const handleHighContrast = (checked) => {
    if (checked) {
      const prev = currentTheme !== 'high-contrast' ? currentTheme : previousTheme;
      setPreviousTheme(prev);
      localStorage.setItem('a11y-previous-theme', prev);
      switchTheme('high-contrast');
    } else {
      switchTheme(previousTheme);
    }
    setHighContrast(checked);
  };

  const isAnyActive = fontSize !== 'md' || reduceMotion || dyslexiaFont || highContrast;
  const isExpanded = variant === 'expanded';
  const rail = isExpanded ? 'px-4' : 'px-3.5';

  const menuContent = (
    <div>
      <div className={cn(rail, 'py-3 border-b border-border')}>
        <h4 className="text-sm font-semibold text-foreground">
          {t('settings.accessibility', 'Accessibility')}
        </h4>
      </div>

      {/* Font Size */}
      <div className={cn(rail, 'py-3 border-b border-border space-y-2')}>
        <span className="block text-xs font-medium text-muted-foreground">
          {t('settings.fontSize', 'Font Size')}
        </span>
        <div className="grid grid-cols-4 gap-1.5">
          {FONT_SIZES.map(({ key, label }) => (
            <Button
              key={key}
              type="button"
              variant={fontSize === key ? 'default' : 'outline'}
              size="sm"
              aria-pressed={fontSize === key}
              className={cn('h-8 px-0 text-xs font-medium', fontSize === key && 'pointer-events-none')}
              onClick={() => handleFontSize(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {/* Toggles */}
      <div className={cn(rail, 'py-1.5 divide-y divide-border/50')}>
        <AccessibilityToggle
          id="a11y-reduce-motion"
          label={t('settings.reduceMotion', 'Reduce Motion')}
          checked={reduceMotion}
          onCheckedChange={handleReduceMotion}
        />
        <AccessibilityToggle
          id="a11y-dyslexia-font"
          label={t('settings.dyslexiaFont', 'Dyslexia Font')}
          checked={dyslexiaFont}
          onCheckedChange={handleDyslexiaFont}
        />
        <AccessibilityToggle
          id="a11y-high-contrast"
          label={t('settings.highContrast', 'High Contrast')}
          checked={highContrast}
          onCheckedChange={handleHighContrast}
        />
      </div>
    </div>
  );

  if (variant === 'sub') {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger className="gap-2">
          <PersonStanding className="size-4" />
          <span>{t('settings.accessibility', 'Accessibility')}</span>
          {isAnyActive && <span className="ml-auto size-1.5 rounded-full bg-primary" />}
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent
            className="dropdown-slide-in p-0 w-72 overflow-hidden"
            sideOffset={8}
          >
            {menuContent}
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
    );
  }

  if (isExpanded) {
    return <div className="border-t border-border">{menuContent}</div>;
  }

  return (
    <TooltipProvider>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild side="bottom">
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="relative"
                aria-label={t('settings.accessibility', 'Accessibility')}
              >
                <PersonStanding className="size-5" />
                {isAnyActive && (
                  <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-primary" />
                )}
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>
            <p>{t('settings.accessibility', 'Accessibility')}</p>
          </TooltipContent>
        </Tooltip>

        <DropdownMenuContent
          align="end"
          sideOffset={8}
          className="dropdown-slide-in w-72 p-0 overflow-hidden"
        >
          {menuContent}
        </DropdownMenuContent>
      </DropdownMenu>
    </TooltipProvider>
  );
};

export default AccessibilityMenu;
