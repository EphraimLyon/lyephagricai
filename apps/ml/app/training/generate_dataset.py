
import random
from pathlib import Path

import numpy as np
import pandas as pd


# ============================================================
# REPRODUCIBILITY AND CONFIGURATION
# ============================================================

random.seed(42)
np.random.seed(42)

NUMBER_OF_RECORDS = 5000

PROJECT_ROOT = Path(__file__).resolve().parents[4]
OUTPUT_DIR = PROJECT_ROOT / "apps" / "ml" / "data" / "raw"

OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


# ============================================================
# CROP PROFILES
# ============================================================
# These are illustrative simulation parameters.
# They are NOT verified Nigerian yield averages or
# official agronomic recommendations.
#
# Planting material rates are illustrative starting values.
# They must be validated against reliable agricultural data.
# ============================================================

CROP_PROFILES = {
    "Maize": {
        "base_yield": 3000,
        "rainfall": 850,
        "temperature": 27,
        "ph": 6.2,
        "n": 100,
        "p": 45,
        "k": 40,
        "planting_material_type": "Seed",
        "planting_material_rate": 20,
        "planting_material_unit": "kg/ha",
    },
    "Rice": {
        "base_yield": 4000,
        "rainfall": 1200,
        "temperature": 27,
        "ph": 6.0,
        "n": 110,
        "p": 40,
        "k": 40,
        "planting_material_type": "Seed",
        "planting_material_rate": 60,
        "planting_material_unit": "kg/ha",
    },
    "Cassava": {
        "base_yield": 18000,
        "rainfall": 1100,
        "temperature": 28,
        "ph": 5.8,
        "n": 70,
        "p": 30,
        "k": 100,
        "planting_material_type": "Stem cuttings",
        "planting_material_rate": 10000,
        "planting_material_unit": "cuttings/ha",
    },
    "Yam": {
        "base_yield": 12000,
        "rainfall": 1200,
        "temperature": 27,
        "ph": 6.0,
        "n": 80,
        "p": 35,
        "k": 100,
        "planting_material_type": "Tuber setts",
        "planting_material_rate": 4000,
        "planting_material_unit": "kg/ha",
    },
    "Tomato": {
        "base_yield": 18000,
        "rainfall": 650,
        "temperature": 25,
        "ph": 6.2,
        "n": 100,
        "p": 50,
        "k": 120,
        "planting_material_type": "Seed",
        "planting_material_rate": 0.5,
        "planting_material_unit": "kg/ha",
    },
    "Soybean": {
        "base_yield": 1800,
        "rainfall": 700,
        "temperature": 27,
        "ph": 6.3,
        "n": 20,
        "p": 40,
        "k": 30,
        "planting_material_type": "Seed",
        "planting_material_rate": 50,
        "planting_material_unit": "kg/ha",
    },
    "Groundnut": {
        "base_yield": 1600,
        "rainfall": 650,
        "temperature": 28,
        "ph": 6.0,
        "n": 20,
        "p": 40,
        "k": 30,
        "planting_material_type": "Seed",
        "planting_material_rate": 80,
        "planting_material_unit": "kg/ha",
    },
    "Cowpea": {
        "base_yield": 1200,
        "rainfall": 600,
        "temperature": 28,
        "ph": 6.2,
        "n": 20,
        "p": 30,
        "k": 30,
        "planting_material_type": "Seed",
        "planting_material_rate": 25,
        "planting_material_unit": "kg/ha",
    },
    "Sorghum": {
        "base_yield": 1800,
        "rainfall": 650,
        "temperature": 30,
        "ph": 6.0,
        "n": 60,
        "p": 30,
        "k": 30,
        "planting_material_type": "Seed",
        "planting_material_rate": 10,
        "planting_material_unit": "kg/ha",
    },
    "Millet": {
        "base_yield": 1200,
        "rainfall": 450,
        "temperature": 30,
        "ph": 6.0,
        "n": 40,
        "p": 20,
        "k": 20,
        "planting_material_type": "Seed",
        "planting_material_rate": 5,
        "planting_material_unit": "kg/ha",
    },
}


# ============================================================
# NIGERIAN STATES AND AGROECOLOGICAL ZONES
# ============================================================

STATES = {
    "Kaduna": "Northern Guinea Savanna",
    "Kano": "Sudan Savanna",
    "Katsina": "Sudan Savanna",
    "Plateau": "Jos Plateau",
    "Niger": "Southern Guinea Savanna",
    "Benue": "Southern Guinea Savanna",
    "Oyo": "Derived Savanna",
    "Ogun": "Forest Zone",
    "Osun": "Forest Zone",
    "Ondo": "Forest Zone",
    "Ekiti": "Forest Zone",
    "Enugu": "Derived Savanna",
    "Anambra": "Forest Zone",
    "Imo": "Forest Zone",
    "Cross River": "Humid Forest",
    "Rivers": "Humid Forest",
    "Delta": "Humid Forest",
    "Borno": "Sahel Savanna",
}


# ============================================================
# SOIL, IRRIGATION AND CROP VARIETIES
# ============================================================

SOIL_TYPES = [
    "Loamy",
    "Sandy",
    "Sandy Loam",
    "Clay",
    "Clay Loam",
]

IRRIGATION_TYPES = [
    "Rain-fed",
    "Drip",
    "Sprinkler",
    "Flood",
]

VARIETIES = {
    "Maize": [
        "SAMMAZ 15",
        "Oba Super 6",
        "SUWAN 1",
        "Local Maize",
    ],
    "Rice": [
        "FARO 44",
        "FARO 52",
        "NERICA 1",
        "Local Rice",
    ],
    "Cassava": [
        "TME 419",
        "TMS 30572",
        "UMUCASS 36",
    ],
    "Yam": [
        "White Yam",
        "Yellow Yam",
        "Water Yam",
    ],
    "Tomato": [
        "Roma VF",
        "UC82B",
        "Local Tomato",
    ],
    "Soybean": [
        "TGX 1448-2E",
        "TGX 1740-2F",
    ],
    "Groundnut": [
        "SAMNUT 22",
        "SAMNUT 24",
    ],
    "Cowpea": [
        "IT89KD-288",
        "Oloyin",
    ],
    "Sorghum": [
        "SAMSORG 14",
        "Improved Sorghum",
    ],
    "Millet": [
        "Ex-Borno",
        "SOSAT-C88",
    ],
}


# ============================================================
# GENERATE ONE FARM OBSERVATION
# ============================================================

def generate_observation(index):

    # Select crop and its corresponding profile.
    crop = random.choice(list(CROP_PROFILES.keys()))
    profile = CROP_PROFILES[crop]

    # Select Nigerian state and agroecological zone.
    state = random.choice(list(STATES.keys()))
    zone = STATES[state]

    # Select farm conditions.
    soil = random.choice(SOIL_TYPES)
    irrigation = random.choice(IRRIGATION_TYPES)

    farm_size = round(random.uniform(0.5, 20), 2)

    # --------------------------------------------------------
    # SOIL CONDITIONS
    # --------------------------------------------------------

    soil_ph = np.clip(
        np.random.normal(profile["ph"], 0.8),
        4.0,
        8.5,
    )

    organic_matter = np.clip(
        np.random.normal(2.5, 1.0),
        0.3,
        7.0,
    )

    # --------------------------------------------------------
    # CLIMATE CONDITIONS
    # --------------------------------------------------------

    rainfall = np.clip(
        np.random.normal(profile["rainfall"], 250),
        200,
        2200,
    )

    temperature = np.clip(
        np.random.normal(profile["temperature"], 3),
        18,
        38,
    )

    # --------------------------------------------------------
    # FERTILIZER APPLICATION
    # --------------------------------------------------------

    nitrogen = np.clip(
        np.random.normal(profile["n"], profile["n"] * 0.35),
        0,
        250,
    )

    phosphorus = np.clip(
        np.random.normal(profile["p"], profile["p"] * 0.35),
        0,
        150,
    )

    potassium = np.clip(
        np.random.normal(profile["k"], profile["k"] * 0.35),
        0,
        250,
    )

    # --------------------------------------------------------
    # PLANTING MATERIAL
    # --------------------------------------------------------
    # Different crops use different planting materials.
    # Examples:
    # Maize  -> Seeds
    # Cassava -> Stem cuttings
    # Yam -> Tuber setts
    #
    # The rate and unit are stored separately so we do not
    # incorrectly label every planting material as seed kg/ha.
    # --------------------------------------------------------

    planting_material_type = profile["planting_material_type"]
    planting_material_unit = profile["planting_material_unit"]

    planting_material_rate = max(
        0,
        np.random.normal(
            profile["planting_material_rate"],
            max(
                profile["planting_material_rate"] * 0.15,
                0.05,
            ),
        ),
    )

    # --------------------------------------------------------
    # PESTS, DISEASES AND FARM MANAGEMENT
    # --------------------------------------------------------

    pest_pressure = random.randint(0, 10)
    disease_pressure = random.randint(0, 10)

    planting_month = random.randint(1, 12)

    weed_control = random.choice(
        [
            "Manual",
            "Chemical",
            "Mechanical",
            "No weed control",
        ]
    )

    irrigation_bonus = {
        "Rain-fed": 0,
        "Drip": 0.12,
        "Sprinkler": 0.10,
        "Flood": 0.08,
    }[irrigation]

    weed_bonus = {
        "Manual": 0.05,
        "Chemical": 0.07,
        "Mechanical": 0.04,
        "No weed control": -0.12,
    }[weed_control]

    soil_bonus = {
        "Loamy": 0.12,
        "Sandy Loam": 0.07,
        "Clay Loam": 0.05,
        "Clay": -0.02,
        "Sandy": -0.08,
    }[soil]

    # --------------------------------------------------------
    # ENVIRONMENTAL EFFECTS
    # --------------------------------------------------------

    rainfall_effect = max(
        0.45,
        1 - abs(rainfall - profile["rainfall"]) / 2500,
    )

    temperature_effect = max(
        0.50,
        1 - abs(temperature - profile["temperature"]) / 30,
    )

    ph_effect = max(
        0.50,
        1 - abs(soil_ph - profile["ph"]) / 5,
    )

    # --------------------------------------------------------
    # FERTILIZER EFFECT
    # --------------------------------------------------------

    fertilizer_effect = (
        0.65
        + 0.35 * min(nitrogen / max(profile["n"], 1), 1.5)
        + 0.15 * min(phosphorus / max(profile["p"], 1), 1.5)
        + 0.10 * min(potassium / max(profile["k"], 1), 1.5)
    )

    # --------------------------------------------------------
    # PEST AND DISEASE EFFECTS
    # --------------------------------------------------------

    pest_effect = 1 - (pest_pressure * 0.025)
    disease_effect = 1 - (disease_pressure * 0.025)

    # --------------------------------------------------------
    # FARM MANAGEMENT EFFECT
    # --------------------------------------------------------

    management_effect = (
        1 + irrigation_bonus + weed_bonus + soil_bonus
    )

    # Random variation to simulate natural yield differences.
    noise = np.random.normal(1, 0.12)

    # --------------------------------------------------------
    # CROP YIELD CALCULATION
    # --------------------------------------------------------

    yield_per_hectare = (
        profile["base_yield"]
        * rainfall_effect
        * temperature_effect
        * ph_effect
        * fertilizer_effect
        * pest_effect
        * disease_effect
        * management_effect
        * noise
    )

    yield_per_hectare = max(100, yield_per_hectare)

    total_yield = yield_per_hectare * farm_size

    # --------------------------------------------------------
    # RETURN GENERATED FARM OBSERVATION
    # --------------------------------------------------------

    return {
        "record_id": f"SYN_{index:06d}",
        "state": state,
        "agroecological_zone": zone,
        "crop": crop,
        "variety": random.choice(VARIETIES[crop]),

        "farm_size_ha": farm_size,

        "soil_type": soil,
        "soil_ph": round(float(soil_ph), 2),
        "organic_matter_pct": round(float(organic_matter), 2),

        "annual_rainfall_mm": round(float(rainfall), 2),
        "mean_temperature_c": round(float(temperature), 2),

        "irrigation": irrigation,

        "fertilizer_n_kg_ha": round(float(nitrogen), 2),
        "fertilizer_p_kg_ha": round(float(phosphorus), 2),
        "fertilizer_k_kg_ha": round(float(potassium), 2),

        "planting_material_type": planting_material_type,
        "planting_material_rate": round(
            float(planting_material_rate), 2
        ),
        "planting_material_unit": planting_material_unit,

        "pest_pressure_score": pest_pressure,
        "disease_pressure_score": disease_pressure,

        "planting_month": planting_month,
        "weed_control": weed_control,

        "yield_kg_per_hectare": round(
            float(yield_per_hectare), 2
        ),
        "total_yield_kg": round(float(total_yield), 2),
    }


# ============================================================
# MAIN DATASET GENERATION FUNCTION
# ============================================================

def main():

    records = [
        generate_observation(i + 1)
        for i in range(NUMBER_OF_RECORDS)
    ]

    df = pd.DataFrame(records)

    output_file = OUTPUT_DIR / "crop_yield_synthetic.csv"

    df.to_csv(output_file, index=False)

    print("\nSynthetic dataset generated successfully!")

    print(f"Total records: {len(df)}")
    print(f"Total columns: {len(df.columns)}")

    print(f"Output: {output_file}")

    print("\nCrop distribution:")
    print(df["crop"].value_counts())

    print("\nPlanting material distribution:")
    print(
        df[
            [
                "crop",
                "planting_material_type",
                "planting_material_unit",
            ]
        ].drop_duplicates().sort_values("crop")
    )

    print("\nYield statistics:")
    print(df["yield_kg_per_hectare"].describe())


if __name__ == "__main__":
    main()
