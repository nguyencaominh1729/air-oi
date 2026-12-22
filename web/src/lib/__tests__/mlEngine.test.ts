import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  AirQualityBundle,
  LinearRegressionModel,
  MlFeatureName,
  RfModel,
} from '../../types/airQuality';
import { explainLinearContributions, predictRandomForest } from '../mlEngine';

const SAMPLE_FEATURES: MlFeatureName[] = ['us_aqi', 'pm2_5'];

describe('predictRandomForest', () => {
  it('traverses split nodes using <= threshold, averages leaves, and rounds to 2 decimals', () => {
    const mockModel: RfModel = {
      model_type: 'RandomForestRegressor',
      features: SAMPLE_FEATURES,
      n_estimators: 3,
      trees: [
        // Tree 1: x[0] <= 100 -> left (50.125), else right (150.5)
        [[0, 100, 1, 2], [50.125], [150.5]],
        // Tree 2: x[1] <= 35 -> left -> x[0] <= 80 ? 40 : 60, else 120
        [[1, 35, 1, 4], [0, 80, 2, 3], [40], [60], [120]],
        // Tree 3: root is a leaf
        [[90]],
      ],
    };

    // Exact boundary x[0] === 100 goes left (50.125), x[1] === 35 goes left -> x[0] > 80 -> 60, tree 3 -> 90
    // Average: (50.125 + 60 + 90) / 3 = 66.708333... -> 66.71
    expect(predictRandomForest(mockModel, [100, 35])).toBe(66.71);

    // Strictly greater than threshold goes right: (150.5 + 120 + 90) / 3 = 120.16666... -> 120.17
    expect(predictRandomForest(mockModel, [100.01, 35.01])).toBe(120.17);
  });

  it('throws RangeError on feature length mismatch or empty forest', () => {
    const mockModel: RfModel = {
      model_type: 'RandomForestRegressor',
      features: SAMPLE_FEATURES,
      n_estimators: 1,
      trees: [[[42]]],
    };

    expect(() => predictRandomForest(mockModel, [10])).toThrow(RangeError);
    expect(() =>
      predictRandomForest({ ...mockModel, trees: [] }, [10, 20]),
    ).toThrow(RangeError);
  });

  it('matches real exported rf_model.json (150 trees) on train_means from air_quality_bundle.json', () => {
    const bundlePath = resolve(
      process.cwd(),
      'public/data/air_quality_bundle.json',
    );
    const rfPath = resolve(process.cwd(), 'public/data/rf_model.json');

    const bundle = JSON.parse(
      readFileSync(bundlePath, 'utf-8'),
    ) as AirQualityBundle;
    const rfModel = JSON.parse(readFileSync(rfPath, 'utf-8')) as RfModel;

    expect(bundle.meta.total_records).toBe(3882);
    expect(rfModel.n_estimators).toBe(150);
    expect(rfModel.trees).toHaveLength(150);

    const pred = predictRandomForest(
      rfModel,
      bundle.ml.linear_regression.train_means,
    );
    expect(pred).toBe(95.91);
  });
});

describe('explainLinearContributions', () => {
  const lrModel: LinearRegressionModel = {
    features: SAMPLE_FEATURES,
    intercept: 10,
    coefficients: [0.5, 2],
    train_means: [80, 30],
  };

  it('computes baseline, prediction, and per-feature contributions with exact additive identity', () => {
    // baseline = 10 + 0.5*80 + 2*30 = 110
    // x = [100, 25] -> contribs = [0.5*(100-80)=10, 2*(25-30)=-10] -> prediction = 110
    const result = explainLinearContributions(lrModel, [100, 25]);

    expect(result.baseline).toBeCloseTo(110, 9);
    expect(result.prediction).toBeCloseTo(110, 9);
    expect(result.contributions).toEqual([
      {
        feature: 'us_aqi',
        value: 100,
        mean: 80,
        coefficient: 0.5,
        contribution: 10,
      },
      {
        feature: 'pm2_5',
        value: 25,
        mean: 30,
        coefficient: 2,
        contribution: -10,
      },
    ]);
  });

  it('returns zero contributions when x equals train_means', () => {
    const result = explainLinearContributions(lrModel, [80, 30]);
    expect(result.prediction).toBeCloseTo(result.baseline, 9);
    expect(result.contributions.every((c) => c.contribution === 0)).toBe(true);
  });

  it('throws RangeError when input length does not match model features', () => {
    expect(() => explainLinearContributions(lrModel, [80])).toThrow(RangeError);
  });
});
