import {
  app,
  BrowserWindow,
  clipboard,
  ContextMenuParams,
  Event as ElectronEvent,
  Menu,
  MenuItemConstructorOptions,
} from 'electron';
import { download } from 'electron-dl';

import { isOSX, nativeTabsSupported, openExternal } from '../helpers/helpers';
import * as log from '../helpers/loggingHelper';
import { setupNativefierWindow } from '../helpers/windowEvents';
import { createNewWindow } from '../helpers/windowHelpers';
import {
  OutputOptions,
  outputOptionsToWindowOptions,
} from '../../../shared/src/options/model';

const attachedWindows = new WeakSet<BrowserWindow>();

function removeUnusedSeparators(
  items: MenuItemConstructorOptions[],
): MenuItemConstructorOptions[] {
  const visibleItems = items.filter((item) => item.visible !== false);
  const cleaned: MenuItemConstructorOptions[] = [];

  for (const item of visibleItems) {
    const isSeparator = item.type === 'separator';
    const prevIsSeparator =
      cleaned.length === 0 || cleaned[cleaned.length - 1].type === 'separator';
    if (isSeparator && prevIsSeparator) {
      continue;
    }
    cleaned.push(item);
  }

  while (
    cleaned.length > 0 &&
    cleaned[cleaned.length - 1].type === 'separator'
  ) {
    cleaned.pop();
  }

  return cleaned;
}

function buildContextMenuTemplate(
  options: OutputOptions,
  targetWindow: BrowserWindow,
  params: ContextMenuParams,
): MenuItemConstructorOptions[] {
  const { editFlags } = params;
  const hasText = params.selectionText.length > 0;
  const isLink = Boolean(params.linkURL);
  const { webContents } = targetWindow;
  const items: MenuItemConstructorOptions[] = [];

  if (params.linkURL) {
    items.push(
      {
        label: 'Open Link in Default Browser',
        click: (): void => {
          openExternal(params.linkURL).catch((err) =>
            log.error('contextMenu Open Link in Default Browser ERROR', err),
          );
        },
      },
      {
        label: 'Open Link in New Window',
        click: (): void => {
          createNewWindow(
            outputOptionsToWindowOptions(options, nativeTabsSupported()),
            setupNativefierWindow,
            params.linkURL,
          );
        },
      },
    );

    if (nativeTabsSupported()) {
      items.push({
        label: 'Open Link in New Tab',
        click: (): void => {
          targetWindow.emit('new-window-for-tab', {
            ...new Event('new-window-for-tab'),
            url: params.linkURL,
          });
        },
      });
    }

    items.push({ type: 'separator' });
  }

  if (params.isEditable && hasText && params.misspelledWord) {
    if (params.dictionarySuggestions.length > 0) {
      for (const suggestion of params.dictionarySuggestions) {
        items.push({
          label: suggestion,
          click: (): void => {
            webContents.replaceMisspelling(suggestion);
          },
        });
      }
    } else {
      items.push({
        label: 'No Guesses Found',
        enabled: false,
      });
    }
    items.push(
      { type: 'separator' },
      {
        label: '&Learn Spelling',
        click: (): void => {
          webContents.session.addWordToSpellCheckerDictionary(
            params.misspelledWord,
          );
        },
      },
      { type: 'separator' },
    );
  }

  if (isOSX() && hasText && !isLink) {
    const truncated =
      params.selectionText.trim().length > 25
        ? `${params.selectionText.trim().slice(0, 24)}…`
        : params.selectionText.trim();
    items.push(
      {
        label: `Look Up “${truncated.replace(/&/g, '&&')}”`,
        click: (): void => {
          webContents.showDefinitionForSelection();
        },
      },
      { type: 'separator' },
    );
  }

  if (hasText) {
    items.push(
      {
        label: '&Search with Google',
        click: (): void => {
          const searchUrl = new URL('https://www.google.com/search');
          searchUrl.searchParams.set('q', params.selectionText);
          openExternal(searchUrl.toString()).catch((err) =>
            log.error('contextMenu Search with Google ERROR', err),
          );
        },
      },
      { type: 'separator' },
    );
  }

  items.push(
    {
      label: 'Cu&t',
      enabled: editFlags.canCut && hasText,
      visible: params.isEditable,
      click: (): void => {
        webContents.cut();
      },
    },
    {
      label: '&Copy',
      enabled: editFlags.canCopy && hasText,
      visible: params.isEditable || hasText,
      click: (): void => {
        webContents.copy();
      },
    },
    {
      label: '&Paste',
      enabled: editFlags.canPaste,
      visible: params.isEditable,
      click: (): void => {
        webContents.paste();
      },
    },
    {
      label: 'Select &All',
      visible: !isOSX(),
      click: (): void => {
        webContents.selectAll();
      },
    },
    { type: 'separator' },
  );

  if (params.mediaType === 'image') {
    items.push(
      {
        label: 'Save I&mage',
        click: (): void => {
          download(targetWindow, params.srcURL).catch((err) =>
            log.error('contextMenu Save Image ERROR', err),
          );
        },
      },
      {
        label: 'Cop&y Image',
        click: (): void => {
          webContents.copyImageAt(params.x, params.y);
        },
      },
      {
        label: 'C&opy Image Address',
        click: (): void => {
          clipboard
            .writeText(params.srcURL)
            .catch((err) =>
              log.error('contextMenu Copy Image Address ERROR', err),
            );
        },
      },
      { type: 'separator' },
    );
  }

  if (params.linkURL && params.mediaType === 'none') {
    items.push(
      {
        label: 'Copy Lin&k',
        click: (): void => {
          clipboard
            .writeText(params.linkURL)
            .catch((err) => log.error('contextMenu Copy Link ERROR', err));
        },
      },
      { type: 'separator' },
    );
  }

  if (!options.disableDevTools) {
    items.push({
      label: 'I&nspect Element',
      click: (): void => {
        webContents.inspectElement(params.x, params.y);
        if (webContents.isDevToolsOpened()) {
          webContents.devToolsWebContents?.focus();
        }
      },
    });
  }

  return removeUnusedSeparators(items);
}

function attachContextMenu(
  options: OutputOptions,
  targetWindow: BrowserWindow,
): void {
  if (attachedWindows.has(targetWindow)) {
    return;
  }
  attachedWindows.add(targetWindow);

  targetWindow.webContents.on(
    'context-menu',
    (_event: ElectronEvent, params: ContextMenuParams) => {
      log.debug('contextMenu.show', { params });
      const template = buildContextMenuTemplate(options, targetWindow, params);
      if (template.length > 0) {
        const menu = Menu.buildFromTemplate(template);
        menu.popup({ window: targetWindow });
      }
    },
  );
}

export function initContextMenu(
  options: OutputOptions,
  window?: BrowserWindow,
): void {
  log.debug('initContextMenu');

  if (window) {
    attachContextMenu(options, window);
  } else {
    for (const win of BrowserWindow.getAllWindows()) {
      attachContextMenu(options, win);
    }
  }

  app.on('browser-window-created', (_event, createdWindow: BrowserWindow) => {
    attachContextMenu(options, createdWindow);
  });
}
