import { ApiError } from '@/src/api/client';
import type { WardrobeResponse } from '@/src/api/types';
import { queryClient } from '@/src/query/client';
import { pushPendingOutfit, wardrobeKey } from '@/src/wardrobe/sync';
import { useWardrobe } from '@/src/wardrobe/wardrobeStore';

const mockWearOutfit = jest.fn();
const mockGetWardrobe = jest.fn();
jest.mock('@/src/api', () => ({
  apiClient: {
    wearOutfit: (...args: unknown[]) => mockWearOutfit(...args),
    getWardrobe: (...args: unknown[]) => mockGetWardrobe(...args),
  },
}));

function response(outfit: WardrobeResponse['outfit'], owned: string[] = []): WardrobeResponse {
  return { level: 1, carrots: 0, owned, outfit, items: [] };
}

describe('wardrobe sync', () => {
  beforeEach(() => {
    mockWearOutfit.mockReset();
    mockGetWardrobe.mockReset();
    queryClient.clear();
    useWardrobe.getState().reset();
  });

  it('marks a pick as pending until the server has it', async () => {
    useWardrobe.getState().wear({ head: 'sprout' });
    expect(useWardrobe.getState().pending).toBe(true);
    mockWearOutfit.mockResolvedValue(response({ head: 'sprout', face: null, neck: null }));

    await pushPendingOutfit();

    expect(mockWearOutfit).toHaveBeenCalledWith({ head: 'sprout', face: null, neck: null });
    expect(useWardrobe.getState()).toMatchObject({ outfit: { head: 'sprout' }, pending: false });
    expect(queryClient.getQueryData(wardrobeKey)).toMatchObject({ outfit: { head: 'sprout' } });
  });

  it('keeps the pick pending when offline', async () => {
    useWardrobe.getState().wear({ head: 'sprout' });
    mockWearOutfit.mockRejectedValue(new Error('Network request failed'));

    await pushPendingOutfit();

    expect(useWardrobe.getState()).toMatchObject({ outfit: { head: 'sprout' }, pending: true });
  });

  it('falls back to the server pick when the server refuses', async () => {
    useWardrobe.getState().wear({ head: 'doppi' });
    mockWearOutfit.mockRejectedValue(new ApiError(403, "'doppi' is not unlocked yet"));
    mockGetWardrobe.mockResolvedValue(response(null));

    await pushPendingOutfit();

    expect(useWardrobe.getState()).toMatchObject({ outfit: null, pending: false });
  });

  it('does nothing when there is nothing to send', async () => {
    await pushPendingOutfit();
    expect(mockWearOutfit).not.toHaveBeenCalled();
  });

  it('sends only once while a request is running', async () => {
    useWardrobe.getState().wear({ head: 'sprout' });
    mockWearOutfit.mockResolvedValue(response({ head: 'sprout', face: null, neck: null }));
    await Promise.all([pushPendingOutfit(), pushPendingOutfit()]);
    expect(mockWearOutfit).toHaveBeenCalledTimes(1);
  });

  it('a newer pick made while sending stays pending', async () => {
    useWardrobe.getState().wear({ head: 'sprout' });
    mockWearOutfit.mockImplementation(async () => {
      useWardrobe.getState().wear({ neck: 'green_scarf' });
      return response({ head: 'sprout', face: null, neck: null });
    });
    await pushPendingOutfit();
    expect(useWardrobe.getState()).toMatchObject({ outfit: { neck: 'green_scarf' }, pending: true });
  });
});
