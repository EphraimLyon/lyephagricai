from contextlib import asynccontextmanager
from math import cos, pi, sin
from pathlib import Path
from typing import Any, Literal

import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, ConfigDict, Field


BASE_DIR = Path(__file__).resolve().parents[1]

MODEL_PATH = BASE_DIR / "models" / "baseline" / "best_baseline_pipeline.joblib"
GHS_MODEL_PATH = (
    BASE_DIR
    / "models"
    / "ghs_wave5"
    / "target_transform_experiment"
    / "RF_leaf_2.joblib"
)

GHS_FEATURES = [
    "selected_plot_area_ha",
    "s11fq3",
    "cropcode",
    "zone",
    "s11fq4",
]
GHS_CATEGORICAL_FEATURES = ["cropcode", "zone", "s11fq4"]

model: Any | None = None
ghs_model: Any | None = None


class CropYieldRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    farm_size_ha: float = Field(gt=0, le=100_000)
    soil_ph: float = Field(ge=0, le=14)
    organic_matter_pct: float = Field(ge=0, le=100)
    annual_rainfall_mm: float = Field(ge=0)
    mean_temperature_c: float
    fertilizer_n_kg_ha: float = Field(ge=0)
    fertilizer_p_kg_ha: float = Field(ge=0)
    fertilizer_k_kg_ha: float = Field(ge=0)
    pest_pressure_score: float = Field(ge=0, le=10)
    disease_pressure_score: float = Field(ge=0, le=10)
    planting_month: int = Field(ge=1, le=12)

    state: str = Field(min_length=1)
    agroecological_zone: str = Field(min_length=1)
    crop: str = Field(min_length=1)
    variety: str = Field(min_length=1)
    soil_type: str = Field(min_length=1)
    irrigation: str = Field(min_length=1)
    planting_material_type: str = Field(min_length=1)
    planting_material_unit: str = Field(min_length=1)
    weed_control: str = Field(min_length=1)


class GhsWave5CropYieldRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    selected_plot_area_ha: float = Field(gt=0)
    s11fq3: float = Field(ge=1, le=100)
    cropcode: int = Field(gt=0)
    zone: int = Field(ge=1, le=6)
    s11fq4: Literal[1.0, 2.0]


@asynccontextmanager
async def lifespan(_: FastAPI):
    global model, ghs_model

    if MODEL_PATH.is_file():
        model = joblib.load(MODEL_PATH)
        print(f"Synthetic crop-yield model loaded from: {MODEL_PATH}")
    else:
        model = None
        print(f"WARNING: Synthetic model artifact not found: {MODEL_PATH}")

    if GHS_MODEL_PATH.is_file():
        try:
            ghs_model = joblib.load(GHS_MODEL_PATH)
            print(f"GHS Wave 5 model loaded from: {GHS_MODEL_PATH}")
        except Exception as exc:
            ghs_model = None
            print(f"WARNING: Could not load GHS Wave 5 model: {exc}")
    else:
        ghs_model = None
        print(f"WARNING: GHS model artifact not found: {GHS_MODEL_PATH}")

    yield

    model = None
    ghs_model = None


app = FastAPI(
    title="LyephAgricAI ML Service",
    description="Agricultural machine-learning prediction service.",
    version="0.3.0",
    lifespan=lifespan,
)


@app.get("/health")
def health_check():
    return {
        "status": "healthy" if model is not None or ghs_model is not None else "degraded",
        "service": "LyephAgricAI ML Service",
        "model_loaded": model is not None,
        "ghs_wave5_model_loaded": ghs_model is not None,
    }


@app.post("/predict/crop-yield")
def predict_crop_yield(request: CropYieldRequest):
    if model is None:
        raise HTTPException(
            status_code=503,
            detail="Synthetic crop-yield model is unavailable.",
        )

    input_values = request.model_dump(exclude={"planting_month"})
    month_angle = 2 * pi * request.planting_month / 12
    input_values["planting_month_sin"] = sin(month_angle)
    input_values["planting_month_cos"] = cos(month_angle)

    feature_columns = list(model.feature_names_in_)
    input_data = pd.DataFrame([input_values], columns=feature_columns)
    predicted_yield = float(model.predict(input_data)[0])
    total_yield = predicted_yield * request.farm_size_ha

    return {
        "crop": request.crop,
        "farm_size_ha": request.farm_size_ha,
        "predicted_yield_kg_per_hectare": round(predicted_yield, 2),
        "estimated_total_yield_kg": round(total_yield, 2),
        "estimated_total_yield_tonnes": round(total_yield / 1000, 3),
        "unit": "kg/ha",
        "model": "Random Forest baseline",
        "dataset": "Synthetic crop-yield dataset",
        "notice": (
            "This is an experimental estimate from a synthetic-data model, "
            "not a guaranteed harvest or a validated field recommendation."
        ),
    }


def _ghs_supported_categories() -> dict[str, list[Any]]:
    if ghs_model is None:
        return {}

    preprocessor = ghs_model.named_steps["preprocess"]
    categorical_pipeline = preprocessor.named_transformers_["categorical"]
    encoder = categorical_pipeline.named_steps["encoder"]

    return {
        feature: list(values)
        for feature, values in zip(GHS_CATEGORICAL_FEATURES, encoder.categories_)
    }


@app.post("/predict/ghs-wave5/crop-yield")
def predict_ghs_wave5_crop_yield(request: GhsWave5CropYieldRequest):
    if ghs_model is None:
        raise HTTPException(
            status_code=503,
            detail="The experimental GHS Wave 5 crop-yield model is unavailable.",
        )

    values = request.model_dump()

    supported_categories = _ghs_supported_categories()
    for feature in GHS_CATEGORICAL_FEATURES:
        if values[feature] not in supported_categories[feature]:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"{feature} code {values[feature]} was not represented "
                    "in the GHS Wave 5 model training data. No prediction "
                    "is returned for this category."
                ),
            )

    input_data = pd.DataFrame(
        [{feature: values[feature] for feature in GHS_FEATURES}],
        columns=GHS_FEATURES,
    )

    try:
        predicted_yield = float(ghs_model.predict(input_data)[0])
    except Exception as exc:
        print(f"GHS Wave 5 prediction failed: {exc}")
        raise HTTPException(
            status_code=500,
            detail="The GHS Wave 5 model could not process this prediction.",
        ) from exc

    if not pd.notna(predicted_yield) or predicted_yield < 0:
        raise HTTPException(
            status_code=500,
            detail="The GHS Wave 5 model returned an invalid yield estimate.",
        )

    return {
        "predicted_yield_kg_per_hectare": round(predicted_yield, 2),
        "unit": "kg/ha",
        "model": "Random Forest, min_samples_leaf=2",
        "model_artifact": "ghs_wave5/target_transform_experiment/RF_leaf_2.joblib",
        "dataset": "Nigeria General Household Survey, Wave 5",
        "target": "yield_kg_ha",
        "training_observations": 68,
        "represented_households": 53,
        "represented_crop_groups": 9,
        "experimental": True,
        "notice": (
            "Experimental estimate based on a small, selective GHS Wave 5 "
            "sample. It is not a guaranteed farm outcome and is not validated "
            "for general prediction across Nigerian crops or locations. "
            "No calibrated prediction interval is available."
        ),
    }
