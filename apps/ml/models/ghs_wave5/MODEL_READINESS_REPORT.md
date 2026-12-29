# LyephAgricAI — GHS Wave 5 Crop-Yield Model Readiness Report

**Assessment date:** 29 December 2026
**Dataset:** Nigeria General Household Survey, Wave 5
**Target:** `yield_kg_ha`
**Status:** Experimental — not approved for general production deployment

## 1. Executive decision

The GHS Wave 5 field-crop experiments demonstrate that a model can learn useful patterns from the eligible observations. However, the available labelled sample is too small and selective to support a general Nigerian crop-yield prediction service.

The current Random Forest is the strongest candidate in household-held-out validation. Its performance deteriorates when entire crop categories are excluded from training. It also has substantial errors at high yields.

**Decision:** Do not present the current model as a generally reliable crop-yield predictor. Keep it experimental while expanding the real-data training set and improving validation coverage.

## 2. Training data and eligibility

- Source: GHS Wave 5 field-crop harvest and associated planting/area records.
- Processed dataset: `apps/ml/data/processed/field_crop_preprocessed.csv`
- Eligible observations: 68.
- Represented households: 53.
- Crop groups represented in the eligible sample: 9.
- Four crop groups have only one eligible observation.
- Target: `yield_kg_ha`.
- Eligibility flag: `primary_yield_eligible`.

Only a small fraction of the original field-crop harvest records qualify for the current primary yield dataset. Many harvested quantities remain unresolved because their units could not be reliably converted to kilograms. The eligible sample must not be treated as representative of all Nigerian farmers, crops, or production conditions.

## 3. Household-held-out validation

Validation method: Leave-One-Household-Out, with preprocessing fitted within each training fold.

| Model | MAE (kg/ha) | RMSE (kg/ha) | R² |
|---|---:|---:|---:|
| Random Forest, leaf size 2 | 1,347.35 | 2,463.24 | 0.5425 |
| Extra Trees | 1,686.87 | 2,952.84 | 0.3426 |
| Median baseline | 1,865.43 | 3,920.10 | -0.1587 |
| Ridge | 2,275.88 | 3,556.74 | 0.0462 |

The ordinary Random Forest is the strongest candidate in this validation setting. This test estimates performance on held-out households where the crop categories are still represented elsewhere in training. It does not establish performance on entirely new crop types.

## 4. Target-transformation experiment

| Model | MAE (kg/ha) | RMSE (kg/ha) | R² |
|---|---:|---:|---:|
| Log-target Random Forest | 1,219.76 | 2,502.24 | 0.5279 |
| Random Forest, leaf size 4 | 1,297.49 | 2,500.43 | 0.5286 |
| Random Forest, leaf size 2 | 1,347.35 | 2,463.24 | 0.5425 |
| Random Forest, leaf size 6 | 1,523.92 | 2,715.60 | 0.4440 |

The log-target model reduces MAE but has a slightly higher RMSE than the leaf-size-2 model. This reflects a trade-off: the log-target model performs better on many lower-yield observations but has larger errors on some high-yield observations.

## 5. Unseen-crop validation

Validation method: Leave-One-Crop-Out, using nine crop groups.

| Model | MAE (kg/ha) | RMSE (kg/ha) | R² |
|---|---:|---:|---:|
| Random Forest, crop code included | 1,666.15 | 3,001.93 | 0.3205 |
| Random Forest, crop code excluded | 1,964.82 | 3,092.92 | 0.2787 |
| Log-target RF, crop code included | 1,652.18 | 3,477.41 | 0.0882 |
| Log-target RF, crop code excluded | 1,618.61 | 3,378.19 | 0.1395 |

Removing crop code does not produce a consistent improvement. Crop identity helps the ordinary Random Forest, while its removal gives the log-target model a modest MAE improvement. Neither result establishes reliable prediction for new crop types.

Four of the nine crop groups have only one observation. Their individual error estimates are unstable and cannot support crop-specific performance claims.

## 6. Residual and calibration findings

The ordinary Random Forest shows regression toward the mean:

- It tends to overpredict in the two lowest yield groups.
- It has larger errors in the upper yield groups.
- It underpredicts the highest-yield group.
- The log-target model improves lower-yield errors but does not solve high-yield underprediction.

Examples of large errors in the residual analysis include observations with actual yields of 9,679, 11,661, and 18,000 kg/ha. These observations should not automatically be labelled erroneous; they demonstrate that the model has difficulty with some high-yield cases.

A single overall MAE or R² therefore does not adequately describe model reliability.

## 7. Current feature set

The current compact feature set includes:

- `selected_plot_area_ha`
- `s11fq3`
- `cropcode`
- `zone`
- `s11fq4`

Preprocessing uses fold-specific numeric and categorical imputation and one-hot encoding. Unknown categories are handled by the encoder, but that technical capability does not guarantee reliable predictions for unfamiliar crops or locations.

## 8. Prediction scope and safeguards

At this stage:

1. Treat all predictions as experimental estimates, not guaranteed yields.
2. Do not claim generalisation to all Nigerian crops, states, seasons, or farming systems.
3. Do not claim reliable cold-start prediction for crop types absent from training.
4. Flag crop types with inadequate training representation.
5. Include a clear uncertainty and limited-data warning in any experimental output.
6. Do not extrapolate beyond the observed training conditions without additional validation.
7. Do not silently replace missing or unresolved input values with assumptions that change the meaning of the prediction.
8. Retain the data provenance and model version associated with each prediction.

The current experiments do not establish a statistically calibrated prediction interval. A future API integration must not invent confidence percentages or present an unvalidated interval as a guarantee.

## 9. Data and validation work still required

Before general deployment:

- Expand the number of verified kilogram-based yield observations.
- Improve coverage across crop types, locations, and production conditions.
- Resolve additional harvest quantity units only where the source documentation supports the conversion.
- Obtain additional observations for crop groups currently represented by very few records.
- Repeat household-held-out and unseen-crop validation on a larger dataset.
- Evaluate performance by crop and yield range, not only by overall metrics.
- Establish an explicit abstention policy for unsupported inputs and conditions.
- Validate the final model on data not used during model selection.

## 10. Artifact and deployment decision

The scripts and experiment outputs are retained under `apps/ml/` and `apps/ml/models/ghs_wave5/`.

The experimental candidate results are evidence for further development, not approval to replace the existing ML API model. Do not promote an experimental joblib artifact into the live prediction service until the training pipeline, model selection, validation, input contract, and safeguards are reviewed together.

**Final assessment: Experimental research candidate. Not ready for general production crop-yield predictions.**
