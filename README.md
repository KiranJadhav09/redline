# fde-filing-redline

A small app you can put in front of a customer quickly: one web page, an API and a PostgreSQL database. The example collects requests.

**There is no login.** Add one before you deploy it or store real customer data.

## Start
Open Docker Desktop first.
```
make setup
make db      # start PostgreSQL
make run
```
Open http://localhost:8160. The API docs are at `/docs`. Tests do not need the database.

## Deploy
`render.yaml` describes the app and database for Render. Check current prices and free-tier limits first.

## Before you build
Write down the customer's problem, who will use this, and how you will know it worked.
