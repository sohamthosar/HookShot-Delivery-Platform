import api from './axios';

export async function getDeliveries() {
  const res = await api.get('/deliveries');
  return res.data;
}

export async function getDeliveryById(id) {
  const res = await api.get(`/deliveries/${id}`);
  return res.data;
}

export async function redeliverDelivery(id) {
  const res = await api.post(
    `/deliveries/${id}/redeliver`,
    {},
    {
      headers: {
        'Idempotency-Key': `manual-redeliver-${id}-${Date.now()}`,
      },
    }
  );
  return res.data;
}
