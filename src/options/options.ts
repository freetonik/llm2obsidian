import { clearVaultHandle, getVaultHandle, saveVaultHandle } from '../storage/vault';

const statusEl = document.getElementById('status') as HTMLDivElement;
const pickBtn = document.getElementById('pick-vault') as HTMLButtonElement;
const clearBtn = document.getElementById('clear-vault') as HTMLButtonElement;

async function refresh() {
  const handle = await getVaultHandle();
  if (handle) {
    statusEl.textContent = `Connected to folder: "${handle.name}"`;
    statusEl.classList.add('connected');
    clearBtn.hidden = false;
  } else {
    statusEl.textContent = 'No vault folder connected. Exports will download as .md / .zip.';
    statusEl.classList.remove('connected');
    clearBtn.hidden = true;
  }
}

pickBtn.addEventListener('click', async () => {
  try {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    }).showDirectoryPicker;
    const handle = await picker({ mode: 'readwrite' });
    await saveVaultHandle(handle);
    await refresh();
  } catch (err) {
    if ((err as Error)?.name !== 'AbortError') {
      statusEl.textContent = `Failed to connect: ${(err as Error).message}`;
    }
  }
});

clearBtn.addEventListener('click', async () => {
  await clearVaultHandle();
  await refresh();
});

refresh();
