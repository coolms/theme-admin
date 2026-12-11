import { createSpyObj, type SpyObj } from '../../../testing/spy-obj';
import { sayOAuthReturn } from './oauth-return';

describe('sayOAuthReturn -- the outcome of a sign-in at the provider', () => {
    it('connected is said as done; every other outcome as not connected', () => {
        const toast = createSpyObj('ToastService', ['success', 'error']);
        sayOAuthReturn('connected', toast);
        expect(toast.success).toHaveBeenCalledExactlyOnceWith('Mailbox connected.');
        expect(toast.error).not.toHaveBeenCalled();

        for (const outcome of ['denied', 'error', 'auth_failed', 'unreachable', 'anything else']) {
            sayOAuthReturn(outcome, toast);
            expect(toast.error.mock.lastCall!, outcome)
                .toEqual(['The account was not connected. Nothing was saved. Please try again.']);
        }
        expect(toast.error).toHaveBeenCalledTimes(5);
        expect(toast.success).toHaveBeenCalledTimes(1);
    });
});
