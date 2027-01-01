import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnalystModeModal from '@/components/preparedness/AnalystModeModal';
import * as adminSession from '@/lib/adminSession';

vi.mock('@/lib/adminSession', () => ({
  primeAdminSession: vi.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('AnalystModeModal', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('keeps the submit disabled while unlocking and does not double-submit', async () => {
    const pending = deferred<void>();
    vi.mocked(adminSession.primeAdminSession).mockReturnValue(pending.promise);
    const onUnlocked = vi.fn();
    render(<AnalystModeModal open onClose={vi.fn()} onUnlocked={onUnlocked} />);

    fireEvent.change(screen.getByLabelText('Admin key'), { target: { value: 'secret-key' } });
    const submit = screen.getByRole('button', { name: 'UNLOCK' });
    fireEvent.click(submit);

    await waitFor(() => {
      const busyButton = screen.getByRole('button', { name: 'CHECKING...' });
      expect((busyButton as HTMLButtonElement).disabled).toBe(true);
    });
    expect(adminSession.primeAdminSession).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'CHECKING...' }));
    expect(adminSession.primeAdminSession).toHaveBeenCalledTimes(1);

    pending.resolve();
    await waitFor(() => expect(onUnlocked).toHaveBeenCalledTimes(1));
  });

  it('shows a safe error when the admin key is rejected', async () => {
    vi.mocked(adminSession.primeAdminSession).mockRejectedValue(new Error('Forbidden — invalid or missing admin key'));
    render(<AnalystModeModal open onClose={vi.fn()} onUnlocked={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Admin key'), { target: { value: 'bad-key' } });
    fireEvent.click(screen.getByRole('button', { name: 'UNLOCK' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Invalid admin key'));
  });
});
