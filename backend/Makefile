.PHONY: install run migrations migrate seed test lint format worker up down

install:
	pip install -r requirements/local.txt

run:
	python manage.py runserver

migrations:
	python manage.py makemigrations

migrate:
	python manage.py migrate

seed:
	python manage.py seed_plans

test:
	pytest

lint:
	ruff check .

format:
	ruff format .

worker:
	celery -A config worker -l info

up:
	docker compose up --build

down:
	docker compose down
