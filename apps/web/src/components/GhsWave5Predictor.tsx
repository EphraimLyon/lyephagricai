'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { Alert, Button, Card, Field, SectionTitle, inputCls } from '@/components/ui';

type FarmDetails = {
  plots: Array<{ id: string; sizeHectares: number | string }>;
};

type PredictionResult = {
  predicted_yield_kg_per_hectare: number;
  unit: string;
  model: string;
  training_observations: number;
  represented_households: number;
  represented_crop_groups: number;
  experimental: boolean;
  notice: string;
};

type PredictionResponse = {
  success: boolean;
  prediction: PredictionResult;
};

const crops = [
  [1010, 'Beans / Cowpea'],
  [1020, 'Cassava'],
  [1070, 'Guinea corn / Sorghum'],
  [1080, 'Maize'],
  [1100, 'Millet / Maiwa'],
  [1110, 'Rice'],
  [2040, 'Beeni-seed / Sesame'],
  [2141, 'Sweet / Bell Pepper (Tatase)'],
  [2290, 'Zobo'],
] as const;

const zones = [
  [1, 'North Central'],
  [2, 'North East'],
  [3, 'North West'],
  [4, 'South East'],
  [5, 'South South'],
  [6, 'South West'],
] as const;

export default function GhsWave5Predictor({
  farmId,
  plotId,
}: {
  farmId: string;
  plotId: string;
}) {
  const [plotArea, setPlotArea] = useState<number | null>(null);
  const [cropcode, setCropcode] = useState('1080');
  const [zone, setZone] = useState('1');
  const [cropShare, setCropShare] = useState('100');
  const [plotType, setPlotType] = useState('1');
  const [loadingPlot, setLoadingPlot] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PredictionResult | null>(null);

  useEffect(() => {
    let active = true;

    api<FarmDetails>(`/farms/${farmId}`)
      .then((farm) => {
        if (!active) return;
        const plot = farm.plots?.find((item) => item.id === plotId);
        const area = Number(plot?.sizeHectares);
        if (Number.isFinite(area) && area > 0) {
          setPlotArea(area);
        } else {
          setError('The selected plot does not have a valid registered area.');
        }
      })
      .catch(() => {
        if (active) setError('Could not load the selected plot area.');
      })
      .finally(() => {
        if (active) setLoadingPlot(false);
      });

    return () => {
      active = false;
    };
  }, [farmId, plotId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!plotArea) return;

    setSubmitting(true);
    setError('');
    setResult(null);

    try {
      const response = await api<PredictionResponse>(
        '/ai/ghs-wave5/crop-yield/predict',
        {
          method: 'POST',
          body: JSON.stringify({
            selected_plot_area_ha: plotArea,
            s11fq3: Number(cropShare),
            cropcode: Number(cropcode),
            zone: Number(zone),
            s11fq4: Number(plotType),
          }),
        },
      );

      if (!response.success || !response.prediction) {
        throw new Error('The prediction service did not return a result.');
      }

      setResult(response.prediction);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to generate a yield estimate. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <SectionTitle title="GHS Wave 5 crop-yield estimate" />
      <p className="mb-4 text-sm text-gray-600">
        Generate an experimental yield estimate using the selected plot and crop details.
      </p>

      {loadingPlot ? (
        <p className="text-sm text-gray-500">Loading plot details…</p>
      ) : (
        <p className="mb-4 text-sm text-gray-600">
          Registered plot area: <strong>{plotArea ?? 'Unavailable'} ha</strong>
        </p>
      )}

      {error && <Alert>{error}</Alert>}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <Field label="Crop">
          <select
            className={inputCls}
            value={cropcode}
            onChange={(event) => setCropcode(event.target.value)}
          >
            {crops.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </Field>

        <Field label="GHS survey zone">
          <select
            className={inputCls}
            value={zone}
            onChange={(event) => setZone(event.target.value)}
          >
            {zones.map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </select>
        </Field>

        <Field label="Percentage of plot planted with this crop">
          <input
            className={inputCls}
            type="number"
            min="1"
            max="100"
            step="1"
            required
            value={cropShare}
            onChange={(event) => setCropShare(event.target.value)}
          />
        </Field>

        <Field label="Cropping arrangement">
          <select
            className={inputCls}
            value={plotType}
            onChange={(event) => setPlotType(event.target.value)}
          >
            <option value="1">Pure stand</option>
            <option value="2">Inter-cropping</option>
          </select>
        </Field>

        <Button type="submit" disabled={loadingPlot || !plotArea || submitting}>
          {submitting ? 'Generating estimate…' : 'Predict crop yield'}
        </Button>
      </form>

      {result && (
        <div className="mt-6 space-y-3">
          <div className="rounded-lg border p-4">
            <p className="text-sm text-gray-500">Estimated yield</p>
            <p className="text-2xl font-semibold">
              {result.predicted_yield_kg_per_hectare.toLocaleString()} {result.unit}
            </p>
            <p className="mt-2 text-sm text-gray-600">
              Model: {result.model}
            </p>
          </div>

          <Alert>
            {result.notice}
          </Alert>

          <p className="text-xs text-gray-500">
            Training sample: {result.training_observations} observations,
            {' '}{result.represented_households} households and
            {' '}{result.represented_crop_groups} crop groups.
          </p>
        </div>
      )}
    </Card>
  );
}
