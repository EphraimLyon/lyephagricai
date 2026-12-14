
package main

import (
	"log"
	"net/http"
	"os"

	"github.com/gin-gonic/gin"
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

	gin.SetMode(gin.ReleaseMode)

	router := gin.New()
	router.Use(gin.Logger(), gin.Recovery())

	// Health check endpoint
	router.GET("/health", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"status":  "healthy",
			"service": "booking-service",
		})
	})

	// Load-balancing test endpoint
	router.GET("/api/v1/booking/instance", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"service":     "booking-service",
			"instance_id": instanceID,
			"message":     "Request successfully handled by Booking Service",
		})
	})

	log.Printf(
		"Booking Service instance %s listening on port %s",
		instanceID,
		port,
	)

	if err := router.Run(":" + port); err != nil {
		log.Fatal(err)
	}
}
