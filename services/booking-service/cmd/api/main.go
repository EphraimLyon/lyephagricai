package main

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
	"github.com/lyeph/vehicle-sharing-platform/booking-service/internal/database"
	"github.com/lyeph/vehicle-sharing-platform/booking-service/internal/handlers"
	"github.com/lyeph/vehicle-sharing-platform/booking-service/internal/middleware"
)

func main() {
	instanceID := os.Getenv("INSTANCE_ID")
	if instanceID == "" {
		instanceID = "booking-default"
	}

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}

	db, err := database.Connect(os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatalf("Database connection failed: %v", err)
	}
	defer db.Close()

	auth, err := middleware.NewAuthenticator()
	if err != nil {
		log.Fatalf("Authentication initialization failed: %v", err)
	}
	defer auth.Close()

	gin.SetMode(gin.ReleaseMode)

	router := gin.New()
	router.Use(gin.Logger(), gin.Recovery())

	// Public health endpoint.
	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "healthy",
			"service": "booking-service",
		})
	})

	// Public readiness endpoint.
	router.GET("/ready", func(c *gin.Context) {
		if err := db.Ping(c.Request.Context()); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{
				"status": "not ready",
			})
			return
		}

		c.JSON(http.StatusOK, gin.H{
			"status":   "ready",
			"database": "connected",
		})
	})

	// Public instance identification endpoint.
	router.GET("/api/v1/booking/instance", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"service":     "booking-service",
			"instance_id": instanceID,
			"message":     "Request successfully handled by Booking Service",
		})
	})

	bookingHandler := &handlers.BookingHandler{
		DB: db,
	}

	// Public vehicle availability lookup.
	router.GET(
		"/api/v1/booking/vehicle/:vehicleID/availability",
		bookingHandler.CheckAvailability,
	)

	// Protected booking endpoints.
	protected := router.Group("/api/v1/booking")
	protected.Use(auth.Middleware())

	protected.POST("", bookingHandler.CreateBooking)
	protected.GET("/:id", bookingHandler.GetBooking)
	protected.PATCH("/:id/status", bookingHandler.UpdateBookingStatus)

	log.Printf(
		"Booking Service instance %s listening on port %s",
		instanceID,
		port,
	)

	if err := router.Run(":" + port); err != nil {
		log.Fatal(err)
	}
}
