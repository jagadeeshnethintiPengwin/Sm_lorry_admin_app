import { notificationTarget } from '../src/utils/notificationTarget';

/**
 * A customer editing their vehicle request sends the office a notice linked to
 * `/vehicle-requests/<id>` — it has to open that request, where the office
 * quotes again.
 */
describe('vehicle request notification links', () => {
  it('opens the request', () => {
    expect(notificationTarget('/vehicle-requests/cmabc123')).toEqual({
      screen: 'VehicleRequestDetails',
      params: { requestId: 'cmabc123' },
    });
  });

  it('opens the requests list for a bare list link, as the web does', () => {
    expect(notificationTarget('/vehicle-requests')).toEqual({
      screen: 'VehicleRequests',
      params: undefined,
    });
  });
});
