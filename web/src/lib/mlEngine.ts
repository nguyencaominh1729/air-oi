import type {
  LinearExplanation,
  LinearFeatureContribution,
  LinearRegressionModel,
  RfModel,
} from '../types/airQuality';

export function predictRandomForest(
  model: RfModel,
  x: readonly number[],
): number {
  if (model.trees.length === 0) {
    throw new RangeError('Random Forest model contains no trees.');
  }
  if (x.length !== model.features.length) {
    throw new RangeError(
      `Expected ${model.features.length} features, received ${x.length}.`,
    );
  }

  let total = 0;

  for (const tree of model.trees) {
    let nodeIdx = 0;
    let node = tree[nodeIdx];

    while (node && node.length !== 1) {
      const [featureIdx, threshold, leftIdx, rightIdx] = node;
      nodeIdx = x[featureIdx] <= threshold ? leftIdx : rightIdx;
      node = tree[nodeIdx];
    }

    if (!node || node.length !== 1) {
      throw new Error(
        `Invalid decision tree traversal: missing leaf at index ${nodeIdx}.`,
      );
    }

    total += node[0];
  }

  const average = total / model.trees.length;
  return Math.round(average * 100) / 100;
}

export function explainLinearContributions(
  lrModel: LinearRegressionModel,
  x: readonly number[],
): LinearExplanation {
  const featureCount = lrModel.features.length;

  if (
    x.length !== featureCount ||
    lrModel.coefficients.length !== featureCount ||
    lrModel.train_means.length !== featureCount
  ) {
    throw new RangeError(
      `Linear model vector length mismatch: expected ${featureCount} features.`,
    );
  }

  let baseline = lrModel.intercept;
  let contributionSum = 0;
  const contributions: LinearFeatureContribution[] = [];

  for (let i = 0; i < featureCount; i++) {
    const feature = lrModel.features[i];
    const value = x[i];
    const mean = lrModel.train_means[i];
    const coefficient = lrModel.coefficients[i];

    baseline += coefficient * mean;
    const contribution = coefficient * (value - mean);
    contributionSum += contribution;

    contributions.push({
      feature,
      value,
      mean,
      coefficient,
      contribution,
    });
  }

  return {
    baseline,
    prediction: baseline + contributionSum,
    contributions,
  };
}
